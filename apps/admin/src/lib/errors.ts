export class ApiError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(code: string, status?: number) {
    super(code);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

const labels: Record<string, string> = {
  invalid_pack: '分类内容不完整',
  invalid_rule: '规则内容不完整',
  invalid_note: '备注至少需要四个字',
  invalid_handle: '账号格式不正确',
  invalid_detector_config: '检测参数格式无效',
  invalid_sample_review: '复核信息不完整或模板家族 ID 格式无效',
  invalid_application_id: '申请记录编号无效',
  invalid_rule_id: '规则编号无效',
  invalid_cursor: '分页游标无效',
  invalid_request: '请求参数无效',
  invalid_version: '版本号无效',
  access_required: 'Access 身份未授权',
  cross_origin_admin_post: '来源域名不被允许，请从管理后台域名访问',
  json_content_type_required: '请求内容类型无效',
  not_found: '接口或资源不存在',
  http_400: '请求参数有误，请检查后重试',
  http_401: 'Access 身份未授权',
  http_403: '当前账号没有管理权限',
  http_404: '请求的资源不存在',
  http_415: '请求内容类型不受支持',
  http_429: '请求过于频繁，请稍后再试',
  http_500: '服务器暂时不可用，请稍后再试',
  http_502: '上游网关异常，请稍后重试',
  http_503: '服务暂时不可用，请稍后重试',
  http_504: '服务响应超时，请稍后重试',
  invalid_response: '管理端暂时不可用，请刷新后重试',
  timeout: '请求超时，请检查网络后重试',
  network_error: '网络连接失败，请检查网络后重试',
  publish_failed: '发布失败',
  rollback_failed: '回退失败',
  import_failed: '导入词库失败',
  export_failed: '导出样本失败',
  release_not_found: '发布记录不存在',
  release_archive_missing: '发布归档不存在',
  release_archive_invalid: '发布归档不可用',
  release_archive_unavailable: '发布存储不可用',
  keyword_packs_unavailable: '公开词库不可用',
  no_active_packs: '没有启用的分类',
};

export function errorCode(error: unknown): string | null {
  if (error instanceof ApiError) return error.code;
  if (error instanceof DOMException) {
    if (error.name === 'TimeoutError') return 'timeout';
    if (error.name === 'AbortError') return 'aborted';
  }
  if (error instanceof TypeError) {
    return 'network_error';
  }
  if (error instanceof Error) {
    if (error.name === 'TimeoutError') return 'timeout';
    if (error.name === 'AbortError') return 'aborted';
    return error.message;
  }
  return null;
}

export function isAuthError(error: unknown): boolean {
  if (error instanceof ApiError && error.status === 401) return true;
  const code = errorCode(error);
  return code === 'access_required' || code === 'http_401';
}

export function isAbortError(error: unknown): boolean {
  return errorCode(error) === 'aborted';
}

export function errorText(error: unknown): string {
  const code = errorCode(error);
  if (!code) return '操作失败';
  return labels[code] ?? code;
}
