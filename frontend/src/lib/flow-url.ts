/** Endereço do Flow já apontando para a conta Google cadastrada (authuser 0 = primeira conta logada no navegador). */
export const FLOW_HOME_URL = "https://labs.google/fx/pt/tools/flow";

const AUTHUSER_KEY = "cg-flow-authuser";

/** Índice da conta Google escolhida (guarda o da conta ativa do Flow), ou null quando não há. */
export function storedFlowAuthuser(): number | null {
  try {
    const raw = window.localStorage.getItem(AUTHUSER_KEY);
    if (raw === null || raw === "") return null;
    const value = Number(raw);
    return Number.isInteger(value) && value >= 0 && value <= 9 ? value : null;
  } catch {
    return null;
  }
}

export function rememberFlowAuthuser(authuser: number | null | undefined) {
  try {
    if (authuser === null || authuser === undefined) window.localStorage.removeItem(AUTHUSER_KEY);
    else window.localStorage.setItem(AUTHUSER_KEY, String(authuser));
  } catch {
    // sem localStorage: segue sem lembrar a conta
  }
}

export function flowHomeUrl(authuser?: number | null): string {
  const index = authuser === undefined ? storedFlowAuthuser() : authuser;
  if (index === null || index === undefined) return FLOW_HOME_URL;
  return `${FLOW_HOME_URL}?authuser=${index}`;
}
