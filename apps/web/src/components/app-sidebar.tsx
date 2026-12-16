// Adapted from the official shadcn sidebar-04 floating sidebar block.
import { useState, type ComponentProps } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
    BookOpen,
    ChevronsUpDown,
    LayoutGrid,
    LogIn,
    LogOut,
    Network,
    RadioTower,
    Settings,
} from "lucide-react";
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarGroup,
    SidebarGroupLabel,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
    SidebarTrigger,
    useSidebar,
} from "@/components/ui/sidebar";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useAppDispatch, useAppSelector } from "@/store";
import { setSettingsOpen } from "@/preferences";
import { supabase } from "@/lib/supabase";

export function AppSidebar({
    mode,
    onLogin,
    ...props
}: ComponentProps<typeof Sidebar> & {
    mode: "live" | "demo" | "planner";
    onLogin?: () => void;
}) {
    const auth = useAppSelector((state) => state.workspace.auth);
    const settingsOpen = useAppSelector(
        (state) => state.preferences.settingsOpen,
    );
    const dispatch = useAppDispatch();
    const { pathname } = useLocation();
    const navigate = useNavigate();
    const { setOpenMobile, isMobile } = useSidebar();
    const [error, setError] = useState("");
    const signedIn = auth.status === "authenticated" && Boolean(auth.userId);
    const base =
        mode === "demo" || (mode === "planner" && !signedIn)
            ? "/demo"
            : "/scenarios";
    const name = signedIn
        ? auth.displayName || "Mein Konto"
        : mode === "planner"
          ? "Lokale Planung"
          : "Demo Workspace";
    const initials = name
        .split(/\s+/)
        .map((part) => part[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();
    function openSettings() {
        setOpenMobile(false);
        dispatch(setSettingsOpen(true));
    }
    async function logout() {
        setError("");
        const result = await supabase?.auth.signOut();
        if (result?.error)
            setError("Abmelden fehlgeschlagen. Bitte erneut versuchen.");
    }
    return (
        <Sidebar
            variant="floating"
            collapsible="icon"
            className="app-navigation"
            {...props}
        >
            <SidebarHeader>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <div className="flex items-center gap-1">
                            <SidebarMenuButton size="lg" asChild>
                                <Link
                                    to={
                                        mode === "planner"
                                            ? "/client-mesh"
                                            : base
                                    }
                                    onClick={() => setOpenMobile(false)}
                                >
                                    <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                                        <Network className="size-4" />
                                    </div>
                                    <div className="grid text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                                        <span className="font-medium">
                                            MeshNetwork
                                        </span>
                                        <span className="text-xs text-muted-foreground">
                                            {mode === "planner"
                                                ? "Mesh-Planer"
                                                : mode === "demo"
                                                  ? "Öffentliche Demo"
                                                  : "Privater Workspace"}
                                        </span>
                                    </div>
                                </Link>
                            </SidebarMenuButton>
                            <SidebarTrigger
                                className="md:hidden"
                                aria-label="Menü schließen"
                            />
                        </div>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>
            <SidebarContent>
                <SidebarGroup>
                    <SidebarGroupLabel>Planung</SidebarGroupLabel>
                    <SidebarMenu>
                        <SidebarMenuItem>
                            <SidebarMenuButton
                                asChild
                                tooltip="Mesh-Planungen"
                                isActive={pathname.startsWith("/client-mesh")}
                            >
                                <Link
                                    to="/client-mesh"
                                    onClick={() => setOpenMobile(false)}
                                >
                                    <Network />
                                    <span>Mesh-Planungen</span>
                                </Link>
                            </SidebarMenuButton>
                        </SidebarMenuItem>
                        {mode !== "planner" && (
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    asChild
                                    tooltip="Browser-Funkmodell"
                                >
                                    <Link
                                        to="/client-radio"
                                        onClick={() => setOpenMobile(false)}
                                    >
                                        <RadioTower />
                                        <span>Browser-Funkmodell</span>
                                    </Link>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        )}
                        <SidebarMenuItem>
                            <SidebarMenuButton
                                asChild
                                tooltip="Szenarien"
                                isActive={
                                    pathname.startsWith(base) &&
                                    !pathname.endsWith("/settings")
                                }
                            >
                                <Link
                                    to={base}
                                    onClick={() => setOpenMobile(false)}
                                >
                                    <LayoutGrid />
                                    <span>Szenarien</span>
                                </Link>
                            </SidebarMenuButton>
                        </SidebarMenuItem>
                    </SidebarMenu>
                </SidebarGroup>
                {mode !== "planner" && (
                    <SidebarGroup>
                        <SidebarGroupLabel>Projekt</SidebarGroupLabel>
                        <SidebarMenu>
                            <SidebarMenuItem>
                                <SidebarMenuButton
                                    asChild
                                    tooltip="Dokumentation"
                                >
                                    <a
                                        href={`${import.meta.env.BASE_URL}docs/`}
                                    >
                                        <BookOpen />
                                        <span>Dokumentation</span>
                                    </a>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                            <SidebarMenuItem>
                                <SidebarMenuButton asChild tooltip="LoRaMesh">
                                    <a
                                        href={`${import.meta.env.BASE_URL}docs/docs/LORA_MESH/`}
                                    >
                                        <RadioTower />
                                        <span>LoRaMesh-Grundlagen</span>
                                    </a>
                                </SidebarMenuButton>
                            </SidebarMenuItem>
                        </SidebarMenu>
                    </SidebarGroup>
                )}
            </SidebarContent>
            <SidebarFooter>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <SidebarMenuButton
                                    size="lg"
                                    aria-label="Benutzermenü öffnen"
                                    className="user-menu-trigger"
                                    isActive={settingsOpen}
                                >
                                    <Avatar className="size-8 rounded-lg">
                                        <AvatarFallback className="rounded-lg bg-sidebar-accent">
                                            {initials}
                                        </AvatarFallback>
                                    </Avatar>
                                    <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                                        <span className="truncate font-medium">
                                            {name}
                                        </span>
                                        <span className="truncate text-xs text-muted-foreground">
                                            {signedIn
                                                ? "Dein Konto"
                                                : "Ohne Anmeldung"}
                                        </span>
                                    </div>
                                    <ChevronsUpDown className="ml-auto size-4 group-data-[collapsible=icon]:hidden" />
                                </SidebarMenuButton>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent
                                side={isMobile ? "bottom" : "top"}
                                align="start"
                                className="min-w-56"
                                onCloseAutoFocus={(event) => {
                                    if (settingsOpen) event.preventDefault();
                                }}
                            >
                                <DropdownMenuLabel className="max-w-64 truncate">
                                    {name}
                                </DropdownMenuLabel>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={openSettings}>
                                    <Settings />
                                    Einstellungen
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                {signedIn ? (
                                    <DropdownMenuItem
                                        onSelect={() => void logout()}
                                    >
                                        <LogOut />
                                        Abmelden
                                    </DropdownMenuItem>
                                ) : (
                                    <DropdownMenuItem
                                        onSelect={() => {
                                            setOpenMobile(false);
                                            if (onLogin) onLogin();
                                            else navigate("/login");
                                        }}
                                    >
                                        <LogIn />
                                        Anmelden
                                    </DropdownMenuItem>
                                )}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </SidebarMenuItem>
                </SidebarMenu>
                {error && (
                    <p className="form-message error" role="alert">
                        {error}
                    </p>
                )}
            </SidebarFooter>
        </Sidebar>
    );
}
