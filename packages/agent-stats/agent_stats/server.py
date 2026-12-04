"""Loopback-only HTTP delivery. No hooks, network clients, or external assets."""
import errno
import json
import os
import re
import stat
import threading
from collections import OrderedDict
from datetime import date, datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from .content import ContentError, ContentReader
from .knowledge import KnowledgeError, KnowledgeReader


CAPABILITIES = {
    "source": "codex+pi+dsh", "adapter_version": "1", "mode": "local rollout JSONL / agent-trace metadata / manual refresh",
    "items": [
        {"name": "会话与轮次", "status": "已验证 / 版本相关", "detail": "session_meta.id；turn_context.turn_id；task_started/task_complete 生命周期。无稳定轮次身份时保留推断或未归属说明。"},
        {"name": "子代理父轮次", "status": "明确身份关联 / 部分覆盖", "detail": "每个子代理轮次记录 root_turn_id，仅在其直接父会话中找到唯一匹配轮次时挂载到该轮。复用的子会话逐轮关联；归属未知或父轮次不在筛选范围时单列标注，不按时间猜测。"},
        {"name": "会话名称", "status": "本地索引 / 版本相关", "detail": "读取来源目录所属 Codex 状态库 threads.name，回退 session_index.jsonl 的 thread_name；刷新采集同步重命名。无名称时标为未命名或子代理会话，单列原生 ID；会话名不从提示词提取。"},
        {"name": "轮次名称", "status": "Prompt 摘要 / 部分覆盖", "detail": "从该轮可读用户 prompt 或子代理 NEW_TASK 提取最多 80 字符的单行摘要；排除运行环境等注入上下文。无可读内容或加密正文时显示轮次序号；会话 ID 与轮次 ID 分别标注。刷新采集后更新历史轮次。"},
        {"name": "工作区名称", "status": "Codex 项目元数据", "detail": "读取来源目录所属状态库 projects.name，优先会话项目关联，否则按项目根目录匹配，并支持 Git worktree。无可核实项目名时回退目录名；原路径保留用于筛选和悬浮查看。刷新采集同步项目重命名。"},
        {"name": "Token", "status": "字段已验证 / 部分覆盖", "detail": "token_count.info.total_token_usage 累计快照；按差分归属。样本总计为输入+输出；缓存与推理分类单独展示、不重复相加；不据此推算计费。"},
        {"name": "缓存 Token", "status": "输入子集 / 部分覆盖", "detail": "缓存读取 = cached_input_tokens；普通输入 = input_tokens − cached_input_tokens；缓存占输入 = 同批有效样本的缓存读取之和 / 输入之和（Token 比例，非请求命中率）。缺失或无效分类不补零，展示轮次覆盖；零输入时比例未知。缓存写入单独展示来源字段与覆盖，不混入读取比例。"},
        {"name": "工具", "status": "已验证 / 部分覆盖", "detail": "response_item function_call/custom_tool_call 与 output 通过 call_id 关联。仅存名称、字节数和事件定位，不保存正文。"},
        {"name": "费用估算", "status": "API 列表价等价估算", "detail": "按已核实模型的当前公开 API 列表价（OpenAI Standard 短上下文；DeepSeek 按 UTC 峰谷时段；Gemini 4 Paid Tier；Claude 5.5 Standard）分别计算普通输入、缓存输入、输出；展示估算覆盖与部分小计。未还原逐请求长上下文、服务等级、Fast mode、地区路由加价和 DeepSeek 中国法定节假日；不含工具附加费。未知模型或缺失分类不补零。codex-auto-review 无公开列表价：仅当来源标记会话为账号范围且轮次不早于 2026-10-06 时按免费规则估算为 0，否则保持未知；该标记也可能是 Agent 身份 / PAT，日志无法区分登录方式。实际账单未知。"},
        {"name": "模型请求数", "status": "不支持", "detail": "没有可靠逐请求身份，不从 token_count 快照或工具次数反推请求数。"},
        {"name": "子 Agent 与分叉", "status": "本机样本验证 / 版本相关", "detail": "保留明确的父子关系；基于本机样本，按各会话新增用量合计。分叉聊天扣除可确认的继承历史；基线缺失或无效时保留未知并提示。旧记录缺少计量标记时，父子同现需刷新采集。"},
        {"name": "pi 适配", "status": "请求级用量 / 记录成本", "detail": "消费 agent-trace 的 pi metadata：按用户 entry 合成轮次，assistant 请求的 input+cacheRead 计入输入，工具调用按 call id 关联；直接使用 pi 记录的 cost.total（provider 实报或模型费率），不以当前 API 列表价重算。fork/clone 按 header 时间跳过复制历史。"},
        {"name": "dsh 适配", "status": "请求级用量 / 无记录成本", "detail": "消费 agent-trace 的 dsh metadata：Trace 解码拼接 Zstandard 会话，按 turn/start、turn/end、assistant/message、tool/call 与 tool/result 映射；inputTokens+cacheReadTokens 计入输入，按请求用量合成累计快照。子代理会话按 dsh header 的 origin/parentSession 归属父会话并嵌套展示，dsh 日志没有父轮次身份，不按时间猜测；seeded 继承前缀不重复计量。dsh 日志不记录请求成本，费用只作 API 列表价估算；对 dsh 日志中已观测但无 token 用量的辅助 LLM 请求（联网搜索、标题生成）在覆盖与费用旁单独标注缺失次数，不猜测金额。"},
        {"name": "隐私", "status": "统计元数据与短摘要", "detail": "保存会话显示名称、最多 80 字符的 Prompt 轮次摘要与统计元数据，不保存完整 prompt、思考、命令、工具参数或输出正文。摘要、名称、项目路径、身份及文件定位仍可能包含敏感信息，仅保存在本机，无上传。"},
    ],
    "documentation": "docs/CODEX-CAPABILITIES.md",
}


_OVERVIEW_TURN_DETAILS = ('tools', 'evidence', 'usage_records', 'unmeasured_llm_requests')
_OVERVIEW_CACHE_LIMIT = 8


def _json_body(data):
    if isinstance(data, (dict, list)):
        return json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
    return data


def _tool_output_bytes(turn):
    """Sum observed tool output sizes; unknown when any size is not observed."""
    tools = turn.get('tools') or []
    sizes = [tool.get('output_bytes') if isinstance(tool, dict) else None for tool in tools]
    if not tools or any(isinstance(size, bool) or not isinstance(size, int) or size < 0 for size in sizes):
        return None
    return sum(sizes)


def project_overview(result):
    """Drop per-turn execution detail from the dashboard overview response.

    The overview only needs per-turn counts and aggregates; full tool and
    evidence arrays stay available through ``/api/session``. Keeping them out of
    this response removes most of a multi-megabyte payload per refresh.
    """
    if not isinstance(result, dict) or not isinstance(result.get('turns'), list):
        return result
    turns = []
    for turn in result['turns']:
        if not isinstance(turn, dict):
            turns.append(turn)
            continue
        item = {key: value for key, value in turn.items() if key not in _OVERVIEW_TURN_DETAILS}
        item['tools_count'] = len(turn.get('tools') or [])
        item['tool_output_bytes'] = _tool_output_bytes(turn)
        turns.append(item)
    return dict(result, turns=turns)


JOURNAL_MAX_BYTES = 2 * 1024 * 1024


def _journal_date(value):
    if not re.fullmatch(r'[0-9]{4}-[0-9]{2}-[0-9]{2}', value):
        return False
    try:
        date.fromisoformat(value)
        return True
    except ValueError:
        return False


class _JournalDirectory:
    def __init__(self, directory):
        self.enabled = directory is not None
        self.lock = threading.Lock()
        self.fd = None
        if self.enabled:
            try:
                # Allow a configured symlink at startup, then pin its target.
                self.fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY | os.O_NONBLOCK)
            except OSError:
                pass  # A configured but inaccessible directory remains an error.

    def open(self):
        with self.lock:
            if self.fd is None:
                raise OSError('Journal directory unavailable')
            # dup() shares directory offsets; open a new file description instead.
            return os.open('.', os.O_RDONLY | os.O_DIRECTORY | os.O_NONBLOCK, dir_fd=self.fd)

    def close(self):
        with self.lock:
            if self.fd is not None:
                os.close(self.fd)
                self.fd = None


def _journal_response(directory, path, params):
    day = params.get('date', '')
    if path.endswith('/day') and not _journal_date(day):
        return 400, {'error': '无效日期'}
    if not directory.enabled:
        return (200, {'enabled': False, 'days': []}) if path.endswith('/days') else (404, {'error': '日报不存在'})
    try:
        # Each request owns an independent descriptor rooted at the pinned directory.
        directory_fd = directory.open()
        try:
            if path.endswith('/days'):
                days = []
                with os.scandir(directory_fd) as entries:
                    for entry in entries:
                        name = entry.name
                        if name.endswith('.md') and _journal_date(name[:-3]):
                            try:
                                if entry.is_file(follow_symlinks=False):
                                    days.append(name[:-3])
                            except FileNotFoundError:
                                pass
                return 200, {'enabled': True, 'days': sorted(days, reverse=True)}
            try:
                fd = os.open(day + '.md', os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory_fd)
            except OSError as exc:
                if exc.errno in (errno.ENOENT, errno.ELOOP, errno.ENOTDIR):
                    return 404, {'error': '日报不存在'}
                raise
            try:
                if not stat.S_ISREG(os.fstat(fd).st_mode):
                    return 404, {'error': '日报不存在'}
                with os.fdopen(fd, 'rb', closefd=False) as stream:
                    data = stream.read(JOURNAL_MAX_BYTES + 1)
                if len(data) > JOURNAL_MAX_BYTES:
                    return 413, {'error': '日报过大'}
                return 200, {'date': day, 'markdown': data.decode('utf-8')}
            finally:
                os.close(fd)
        finally:
            os.close(directory_fd)
    except (OSError, UnicodeError):
        return 500, {'error': '日报读取失败，请检查目录与文件权限'}


def make_server(store, paths, port=8765, instance="local", archive_only=False, content_reader=None, journal_dir=None,
                knowledge_reader=None):
    lock = threading.RLock()
    static = Path(__file__).parent / "static"
    capabilities = dict(CAPABILITIES)
    content_reader = content_reader or ContentReader(None)
    knowledge_reader = knowledge_reader or KnowledgeReader()
    capabilities['items'] = list(CAPABILITIES['items']) + [
        {'name': '执行正文', 'status': '按需读取 Trace content 归档',
         'detail': '任务详情展示已脱敏的请求、回复、推理摘要和工具输入输出；正文不写入统计库，不依赖 Knowledge。未覆盖的任务明确提示。'}]
    if archive_only:
        capabilities["mode"] = "agent-trace metadata archive / no Codex, pi or dsh source access"
    # Archive-only refresh reports the already-received projection without
    # touching Codex logs; it never pretends to have imported anything.
    archive_only_report = {
        "scanned": 0, "imported": 0, "skipped": 0, "errors": [],
        "warnings": ["归档只读模式：本次刷新未读取 Codex 源日志，仅重新读取已接收的数据。"],
        "mode": "archive_only",
    }
    # Empty until a store reports its database file; stub stores stay uncached.
    overview_cache = OrderedDict()

    def database_version():
        path = getattr(store, 'path', None)
        if path is None:
            return None
        try:
            stat = Path(path).stat()
        except OSError:
            return None
        return (stat.st_mtime_ns, stat.st_size)

    def overview_body(params):
        """Serialize one overview response, reusing it while the database is unchanged."""
        version = database_version()
        key = None if version is None else (version, tuple(sorted(params.items())))
        if key is not None and key in overview_cache:
            overview_cache.move_to_end(key)
            return overview_cache[key]
        body = _json_body(project_overview(store.query(params)))
        if key is not None:
            overview_cache[key] = body
            while len(overview_cache) > _OVERVIEW_CACHE_LIMIT:
                overview_cache.popitem(last=False)
        return body

    class Handler(BaseHTTPRequestHandler):
        def setup(self):
            super().setup()
            self.connection.settimeout(10)

        def log_message(self, fmt, *args):
            pass  # Never print source paths, query strings, or payloads.

        def respond(self, status, data, content_type="application/json; charset=utf-8"):
            body = _json_body(data)
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'")
            self.end_headers()
            self.wfile.write(body)

        def allowed(self):
            host = self.headers.get("Host", "")
            expected = "127.0.0.1:%s" % self.server.server_port
            if host not in (expected, "localhost:%s" % self.server.server_port):
                self.respond(403, {"error": "仅允许本机访问"})
                return False
            origin = self.headers.get("Origin")
            if origin and origin not in ("http://" + host,):
                self.respond(403, {"error": "拒绝跨来源访问"})
                return False
            return True

        def do_GET(self):
            if not self.allowed():
                return
            url = urlsplit(self.path)
            params = {k: v[-1] for k, v in parse_qs(url.query).items()}
            try:
                if url.path == '/api/knowledge/status':
                    return self.respond(200, {'enabled': knowledge_reader.enabled})
                if url.path in ('/api/journal/days', '/api/journal/day'):
                    status, result = _journal_response(journal, url.path, params)
                    return self.respond(status, result)
                with lock:
                    if url.path == "/api/overview":
                        result = overview_body(params)
                    elif url.path == "/api/session":
                        result = store.detail(params.get("id", ""), params)
                        if result is None:
                            return self.respond(404, {"error": "会话不存在"})
                    elif url.path in ('/api/session-content', '/api/session-content/blob'):
                        identity = params.get('id', '')
                        detail = store.detail(identity)
                        if detail is None:
                            return self.respond(404, {'error': '会话不存在'})
                        turn_id = params.get('turn_id')
                        if turn_id and not any(turn.get('native_id') == turn_id for turn in detail['turns']):
                            return self.respond(404, {'error': '轮次不存在'})
                        if url.path.endswith('/blob'):
                            result = content_reader.blob(identity, params.get('event_id', ''), params.get('pointer', ''))
                        else:
                            result = content_reader.page(identity, turn_id, params.get('after', 0), params.get('limit', 50),
                                                         params.get('archive_id'), params.get('revision'))
                    elif url.path == "/api/capabilities":
                        result = capabilities
                    elif url.path in ("/", "/index.html") or re.fullmatch(r"/assets/[A-Za-z0-9_-]+\.(?:js|css)", url.path):
                        filename = "index.html" if url.path == "/" else url.path[1:]
                        if not (static / filename).is_file():
                            return self.respond(404, {"error": "静态资源不存在，请重新构建前端"})
                        mime = {"html": "text/html", "js": "text/javascript", "css": "text/css"}[filename.rsplit(".", 1)[-1]]
                        return self.respond(200, (static / filename).read_bytes(), mime + "; charset=utf-8")
                    else:
                        return self.respond(404, {"error": "接口不存在"})
                self.respond(200, result)
            except ContentError as exc:
                self.respond(exc.status, {'error': str(exc)})
            except (ValueError, TypeError) as exc:
                self.respond(400, {"error": str(exc)})
            except Exception:
                self.respond(500, {"error": "本机查询失败，请检查数据库和运行权限"})

        def do_POST(self):
            if not self.allowed():
                return
            knowledge_operation = {
                '/api/knowledge/search': knowledge_reader.search,
                '/api/knowledge/read': knowledge_reader.read,
            }.get(self.path)
            if self.path != '/api/refresh' and knowledge_operation is None:
                return self.respond(404, {"error": "接口不存在"})
            try:
                size = int(self.headers.get("Content-Length", "0"))
                if size < 0 or size > 4096:
                    return self.respond(413, {"error": "请求过大"})
                if self.headers.get("Content-Type", "").split(";")[0] != "application/json":
                    return self.respond(415, {"error": "需要 application/json"})
                payload = json.loads(self.rfile.read(size) or b"{}")
                if knowledge_operation is not None:
                    return self.respond(200, knowledge_operation(payload))
                if archive_only:
                    report = dict(archive_only_report)
                    report["received_at"] = datetime.now(timezone.utc).isoformat()
                    return self.respond(200, report)
                with lock:
                    result = store.import_paths(paths, instance=instance)
                self.respond(200, result)
            except KnowledgeError as exc:
                self.respond(exc.status, {'error': str(exc)})
            except (ValueError, TypeError, RecursionError):
                self.respond(400, {"error": "无效请求"})
            except Exception:
                message = ('Knowledge 本机查询失败' if knowledge_operation is not None
                           else '采集失败，Agent 运行不受影响；请检查源文件与数据库权限')
                self.respond(500, {'error': message})

    journal = _JournalDirectory(journal_dir)

    class Server(ThreadingHTTPServer):
        def server_close(self):
            try:
                super().server_close()
            finally:
                journal.close()

    try:
        return Server(("127.0.0.1", port), Handler)
    except BaseException:
        journal.close()
        raise
