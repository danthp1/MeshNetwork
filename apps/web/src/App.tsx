import { useEffect } from "react";
import {
    createHashRouter,
    createRoutesFromElements,
    Navigate,
    Outlet,
    Route,
    RouterProvider,
} from "react-router-dom";
import { AuthPage } from "@/pages/AuthPage";
import { ScenarioListPage } from "@/pages/ScenarioListPage";
import { ScenarioDetailPage } from "@/pages/ScenarioDetailPage";
import { ClientRadioPage } from "@/pages/ClientRadioPage";
import {
    ClientMeshPage,
    ClientMeshIndexPage,
    ClientMeshNewPage,
} from "@/pages/ClientMeshPage";
import { WorkspaceLayout } from "@/components/WorkspaceLayout";
import { PlannerShell } from "@/components/planner/PlannerShell";
import { authChanged, useAppDispatch } from "@/store";
import { supabase } from "@/lib/supabase";
import { AppearanceBridge } from "@/components/AppearanceBridge";
import { SettingsRedirect } from "@/components/SettingsRedirect";

function AuthBridge() {
    const dispatch = useAppDispatch();
    useEffect(() => {
        if (!supabase) {
            dispatch(
                authChanged({
                    status: "anonymous",
                    userId: null,
                    displayName: "",
                }),
            );
            return;
        }
        let alive = true;
        function sync(
            user: {
                id: string;
                email?: string;
                user_metadata: Record<string, unknown>;
            } | null,
        ) {
            if (!alive) return;
            dispatch(
                authChanged({
                    status: user ? "authenticated" : "anonymous",
                    userId: user?.id ?? null,
                    displayName: user
                        ? String(
                              user.user_metadata.display_name ??
                                  user.email?.split("@")[0] ??
                                  "Mein Konto",
                          )
                        : "",
                }),
            );
        }
        const { data } = supabase.auth.onAuthStateChange((_event, session) =>
            sync(session?.user ?? null),
        );
        supabase.auth
            .getSession()
            .then(({ data: result }) => sync(result.session?.user ?? null))
            .catch(() => sync(null));
        return () => {
            alive = false;
            data.subscription.unsubscribe();
        };
    }, [dispatch]);
    return null;
}
function RootLayout() {
    return (
        <>
            <AuthBridge />
            <AppearanceBridge />
            <Outlet />
        </>
    );
}
const router = createHashRouter(
    createRoutesFromElements(
        <Route element={<RootLayout />}>
            <Route path="/" element={<Navigate to="/scenarios" replace />} />
            <Route path="/login" element={<AuthPage />} />
            <Route path="/client-radio" element={<ClientRadioPage />} />
            <Route element={<PlannerShell />}>
                <Route path="/client-mesh" element={<ClientMeshIndexPage />} />
                <Route
                    path="/client-mesh/new"
                    element={<ClientMeshNewPage />}
                />
                <Route path="/client-mesh/:id" element={<ClientMeshPage />} />
            </Route>
            <Route path="/scenarios" element={<WorkspaceLayout mode="live" />}>
                <Route index element={<ScenarioListPage />} />
                <Route
                    path="settings"
                    element={<SettingsRedirect mode="live" />}
                />
                <Route path=":id" element={<ScenarioDetailPage />} />
            </Route>
            <Route path="/demo" element={<WorkspaceLayout mode="demo" />}>
                <Route index element={<ScenarioListPage />} />
                <Route
                    path="settings"
                    element={<SettingsRedirect mode="demo" />}
                />
                <Route path=":id" element={<ScenarioDetailPage />} />
            </Route>
            <Route path="*" element={<Navigate to="/" replace />} />
        </Route>,
    ),
);
export default function App() {
    return <RouterProvider router={router} />;
}
