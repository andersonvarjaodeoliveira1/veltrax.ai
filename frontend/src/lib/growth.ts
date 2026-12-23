export type MonthlyReport = {
  month: string;
  label: string;
  clips: number;
  posts: number;
  minutes: number;
  seconds: number;
};

export type ReferralSummary = {
  code: string;
  link: string;
  reward_tasks: number;
  referred_count: number;
  rewarded_tasks: number;
  bonus_tasks: number;
};

export type AgencyKind = "equipe" | "conta";
export type AgencyRole = "dono" | "editor" | "leitor";

export type AgencyLink = {
  id: string;
  user_id: string;
  email: string;
  name?: string | null;
  kind: AgencyKind;
  role: AgencyRole;
  label: string;
  agency_email?: string | null;
  agency_name?: string | null;
};

export type AgencyOverview = {
  month: string;
  label: string;
  accounts: (Omit<AgencyLink, "id"> & { link_id: string; clips: number; minutes: number; posts: number })[];
  totals: { clips: number; minutes: number; posts: number };
};

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/growth/${path}`, { cache: "no-store", ...init });
  const data = (await response.json().catch(() => ({}))) as T & { detail?: string; error?: string };
  if (!response.ok) {
    throw new Error(data.detail || data.error || "Não foi possível falar com o servidor agora");
  }
  return data;
}

export const growth = {
  monthlyReport: (month?: string) => call<MonthlyReport>(`account/monthly-report${month ? `?month=${month}` : ""}`),
  referral: () => call<ReferralSummary>("referrals"),
  agency: () => call<{ links: AgencyLink[]; agencies: AgencyLink[] }>("agency"),
  overview: () => call<AgencyOverview>("agency/overview"),
  addLink: (payload: { email: string; kind: AgencyKind; role: AgencyRole; label: string }) =>
    call<{ user_id: string; email: string }>("agency/links", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
  updateLink: (id: string, payload: { role?: AgencyRole; label?: string }) =>
    call<{ status: string }>(`agency/links/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    }),
  removeLink: (id: string) => call<{ status: string }>(`agency/links/${id}`, { method: "DELETE" }),
};
