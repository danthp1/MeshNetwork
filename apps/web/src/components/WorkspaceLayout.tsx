import { useEffect } from "react";
import { Link, Navigate, Outlet, useLocation } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
    SidebarInset,
    SidebarProvider,
    SidebarTrigger,
} from "@/components/ui/sidebar";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { AppSidebar } from "@/components/app-sidebar";
import { SettingsDialog } from "@/components/SettingsDialog";
import {
    enterWorkspace,
    loadWorkspace,
    useAppDispatch,
    useAppSelector,
} from "@/store";
import { LoadingState } from "./States";

export function WorkspaceLayout({ mode }: { mode: "live" | "demo" }) {
    const dispatch = useAppDispatch();
    const { auth, detail } = useAppSelector((state) => state.workspace);
    const location = useLocation();
    const base = mode === "demo" ? "/demo" : "/scenarios";
    const settings = location.pathname.endsWith("/settings");
    useEffect(() => {
        dispatch(enterWorkspace(mode));
        if (mode === "live" && auth.userId) {
            const request = dispatch(loadWorkspace(auth.userId));
            return () => request.abort();
        }
    }, [dispatch, mode, auth.userId]);
    if (mode === "live" && auth.status === "loading") return <LoadingState />;
    if (mode === "live" && auth.status !== "authenticated")
        return (
            <Navigate replace to="/login" state={{ from: location.pathname }} />
        );
    return (
        <TooltipProvider>
            <SidebarProvider
                className="app-shell"
                style={{ "--sidebar-width": "15rem" } as React.CSSProperties}
            >
                <AppSidebar mode={mode} />
                <SidebarInset className="app-inset">
                    <header className="workspace-toolbar">
                        <SidebarTrigger aria-label="Menü öffnen" />
                        <Separator
                            orientation="vertical"
                            className="mr-1 h-4"
                        />
                        <Breadcrumb>
                            <BreadcrumbList>
                                <BreadcrumbItem>
                                    <BreadcrumbLink asChild>
                                        <Link to={base}>Szenarien</Link>
                                    </BreadcrumbLink>
                                </BreadcrumbItem>
                                {(settings ||
                                    (location.pathname !== base && detail)) && (
                                    <>
                                        <BreadcrumbSeparator />
                                        <BreadcrumbItem>
                                            <BreadcrumbPage>
                                                {settings
                                                    ? "Einstellungen"
                                                    : detail?.scenario.name}
                                            </BreadcrumbPage>
                                        </BreadcrumbItem>
                                    </>
                                )}
                            </BreadcrumbList>
                        </Breadcrumb>
                        <div className="toolbar-right">
                            {mode === "demo" && (
                                <>
                                    <span className="preview-badge">DEMO</span>
                                    {!auth.userId && (
                                        <Button variant="outline" asChild>
                                            <Link to="/login">Anmelden</Link>
                                        </Button>
                                    )}
                                </>
                            )}
                        </div>
                    </header>
                    <div className="workspace-content">
                        <Outlet />
                    </div>
                </SidebarInset>
                <SettingsDialog />
            </SidebarProvider>
        </TooltipProvider>
    );
}
