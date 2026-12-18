import { redirect } from "next/navigation";

// Keep old links working without exposing the public signup form.
export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string | string[] }>;
}) {
  const { invite } = await searchParams;
  redirect(typeof invite === "string" && invite
    ? `/login?invite=${encodeURIComponent(invite)}`
    : "/login");
}
