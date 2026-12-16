import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { AppSidebar } from "@/components/app-sidebar";
import { SettingsDialog } from "@/components/SettingsDialog";
import {
    SidebarInset,
    SidebarProvider,
    SidebarTrigger,
} from "@/components/ui/sidebar";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Separator } from "@/components/ui/separator";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useEffect, useRef, useState } from "react";
import { useAppSelector } from "@/store";
import { Button } from "@/components/ui/button";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogTitle,
} from "@/components/ui/dialog";

/** The example workspace shell, without live-workspace loading or authentication gates. */
export function PlannerShell() {
    const { pathname } = useLocation();
    const navigate = useNavigate(),
        [loginOpen, setLoginOpen] = useState(false),
        stay = useRef<HTMLButtonElement>(null);
    const plan = useAppSelector((s) =>
        s.plannerPlans.items.find((p) => pathname === `/client-mesh/${p.id}`),
    );
    const count = useAppSelector((s) => s.plannerPlans.items.length);
    useEffect(() => {
        if (!count) return;
        const warn = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = "";
        };
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [count]);
    return (
        <TooltipProvider>
            <SidebarProvider
                defaultOpen={false}
                className="app-shell mesh-planner-shell"
                style={{ "--sidebar-width": "15rem" } as React.CSSProperties}
            >
                <AppSidebar
                    mode="planner"
                    onLogin={() =>
                        count ? setLoginOpen(true) : navigate("/login")
                    }
                />
                <SidebarInset className="app-inset mesh-planner-inset">
                    <header className="workspace-toolbar mesh-planner-shell-toolbar">
                        <SidebarTrigger aria-label="Menü öffnen" />
                        <Separator orientation="vertical" className="h-4" />
                        <Breadcrumb>
                            <BreadcrumbList>
                                <BreadcrumbItem>
                                    <BreadcrumbLink asChild>
                                        <Link to="/client-mesh">
                                            Mesh-Planungen
                                        </Link>
                                    </BreadcrumbLink>
                                </BreadcrumbItem>
                                {plan && (
                                    <>
                                        <BreadcrumbSeparator />
                                        <BreadcrumbItem>
                                            <BreadcrumbPage>
                                                {plan.name}
                                            </BreadcrumbPage>
                                        </BreadcrumbItem>
                                    </>
                                )}
                            </BreadcrumbList>
                        </Breadcrumb>
                    </header>
                    <div className="mesh-planner-shell-content">
                        <Outlet />
                    </div>
                </SidebarInset>
                <SettingsDialog />
                <Dialog open={loginOpen} onOpenChange={setLoginOpen}>
                    <DialogContent
                        onOpenAutoFocus={(event) => {
                            event.preventDefault();
                            stay.current?.focus();
                        }}
                    >
                        <DialogTitle>Zum Konto wechseln?</DialogTitle>
                        <DialogDescription>
                            Beim Kontowechsel werden lokale Entwürfe verworfen.
                        </DialogDescription>
                        <DialogFooter>
                            <Button
                                ref={stay}
                                variant="ghost"
                                onClick={() => setLoginOpen(false)}
                            >
                                Hier bleiben
                            </Button>
                            <Button
                                onClick={() => {
                                    setLoginOpen(false);
                                    navigate("/login", {
                                        state: { from: "/client-mesh" },
                                    });
                                }}
                            >
                                Anmelden
                            </Button>
                        </DialogFooter>
                    </DialogContent>
                </Dialog>
            </SidebarProvider>
        </TooltipProvider>
    );
}
