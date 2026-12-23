import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { waitForSession } from "@/lib/wait-for-session";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    await waitForSession(2000);
    // Sessão local, sem ir à rede a cada clique no menu: quem valida o token e o cargo é cada função do servidor.
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw redirect({ to: "/login", replace: true });
    return { usuarioId: data.session.user.id };
  },
  component: Outlet,
});