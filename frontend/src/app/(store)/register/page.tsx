import { redirect } from "next/navigation";

// Sign-up and sign-in are one OTP flow (no passwords): the first verified login creates the account.
type Props = { searchParams: Promise<{ next?: string; ref?: string }> };

export default async function RegisterPage({ searchParams }: Props) {
  const { next, ref } = await searchParams;
  const p = new URLSearchParams({ mode: "register" });
  if (next) p.set("next", next);
  if (ref) p.set("ref", ref);
  redirect(`/login?${p}`);
}
