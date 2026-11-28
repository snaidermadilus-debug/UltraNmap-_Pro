export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: string;
  status: number;
  aborted?: boolean;
}

export interface ApiFetchOptions extends RequestInit {
  expectText?: boolean;
  timeoutMs?: number;
}

let memoryApiToken: string | null = null;
const unauthorizedListeners = new Set<() => void>();

export function setApiToken(token: string | null): void {
  const clean = token ? token.trim() : '';
  memoryApiToken = clean || null;
}

export function getApiToken(): string | null {
  return memoryApiToken;
}

export function clearApiToken(): void {
  memoryApiToken = null;
}

export function onUnauthorized(listener: () => void): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

function notifyUnauthorized() {
  unauthorizedListeners.forEach((cb) => {
    try {
      cb();
    } catch {}
  });
}

export async function apiFetch<T = any>(
  input: RequestInfo | URL,
  options: ApiFetchOptions = {}
): Promise<ApiResponse<T>> {
  const { expectText = false, timeoutMs = 15000, signal: externalSignal, headers: customHeaders, ...restInit } = options;

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      success: false,
      status: 0,
      error: 'Sem conexão de rede no navegador. Verifique sua rede local ou conexão.'
    };
  }

  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      return { success: false, status: 0, aborted: true, error: 'Requisição cancelada.' };
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timeoutId = timeoutMs > 0
    ? setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs)
    : null;

  try {
    const mergedHeaders = new Headers(customHeaders);
    if (!mergedHeaders.has('Authorization') && !mergedHeaders.has('x-api-token') && memoryApiToken) {
      mergedHeaders.set('Authorization', `Bearer ${memoryApiToken}`);
    }

    const res = await fetch(input, {
      ...restInit,
      headers: mergedHeaders,
      signal: controller.signal
    });

    const status = res.status;
    if (status === 401) {
      notifyUnauthorized();
    }
    const contentType = (res.headers.get('content-type') || '').toLowerCase();

    if (expectText && res.ok) {
      if (contentType.includes('text/html')) {
        return {
          success: false,
          status,
          error: 'O servidor retornou HTML inesperado em vez de saída XML/texto.'
        };
      }
      if (contentType.includes('application/json')) {
        try {
          const jsonErr = await res.json();
          if (jsonErr && jsonErr.success === false) {
            return {
              success: false,
              status,
              error: jsonErr.error || getDefaultErrorMessage(status)
            };
          }
          return {
            success: true,
            status,
            data: jsonErr?.data ?? jsonErr
          };
        } catch {
          return {
            success: false,
            status,
            error: `Resposta JSON malformada recebida do servidor (HTTP ${status}).`
          };
        }
      }
      const text = await res.text();
      return {
        success: true,
        status,
        data: text as unknown as T
      };
    }

    const rawText = await res.text();

    if (!rawText || !rawText.trim()) {
      if (!res.ok) {
        return {
          success: false,
          status,
          error: getDefaultErrorMessage(status)
        };
      }
      return {
        success: false,
        status,
        error: `Resposta vazia inesperada do servidor (HTTP ${status}).`
      };
    }

    let parsedJson: any = null;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      if (!res.ok) {
        return {
          success: false,
          status,
          error: getDefaultErrorMessage(status)
        };
      }
      return {
        success: false,
        status,
        error: `Resposta inválida do servidor (JSON malformado ou formato inesperado: ${contentType || 'desconhecido'}).`
      };
    }

    if (!res.ok) {
      return {
        success: false,
        status,
        error: (parsedJson && typeof parsedJson.error === 'string' && parsedJson.error)
          ? parsedJson.error
          : getDefaultErrorMessage(status)
      };
    }

    if (parsedJson && typeof parsedJson === 'object' && !Array.isArray(parsedJson)) {
      if (parsedJson.success === false) {
        return {
          success: false,
          status,
          error: parsedJson.error || getDefaultErrorMessage(status)
        };
      }
      return {
        success: true,
        data: parsedJson.data !== undefined ? parsedJson.data : parsedJson,
        status
      };
    }

    return {
      success: false,
      status,
      error: 'Estrutura de resposta JSON inválida recebida do servidor.'
    };
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      if (timedOut) {
        return {
          success: false,
          status: 408,
          error: 'Tempo limite de comunicação com o servidor excedido (Timeout).'
        };
      }
      return {
        success: false,
        status: 0,
        aborted: true,
        error: 'Requisição cancelada.'
      };
    }

    return {
      success: false,
      status: 0,
      error: 'Servidor indisponível ou falha de comunicação. Verifique se o backend está em execução.'
    };
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

function getDefaultErrorMessage(status: number): string {
  switch (status) {
    case 400:
      return 'Parâmetros inválidos na requisição (HTTP 400).';
    case 401:
      return 'Acesso não autorizado (HTTP 401). Token de API ausente ou inválido.';
    case 403:
      return 'Permissão negada pelo servidor (HTTP 403).';
    case 404:
      return 'Recurso ou rota não encontrada no servidor (HTTP 404).';
    case 408:
      return 'Tempo limite da requisição esgotado (HTTP 408).';
    case 429:
      return 'Limite de requisições excedido. Aguarde antes de tentar novamente (HTTP 429).';
    case 500:
      return 'Erro interno ao processar solicitação no servidor (HTTP 500).';
    case 502:
    case 503:
    case 504:
      return `Servidor temporariamente indisponível (HTTP ${status}).`;
    default:
      return `Erro de resposta do servidor (HTTP ${status}).`;
  }
}
