import { KeyRound, LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from "@/components/ui/dropdown-menu";
import { useAuth } from "@/auth/AuthProvider";
import { useI18n } from "@/i18n";

export default function AccountMenu() {
  const { t } = useI18n();
  const { user, logout } = useAuth();

  if (!user) {
    return null;
  }

  const initial = String(user.name || user.phone || "?").trim().slice(0, 1).toUpperCase();

  return (
    <>
      <div data-tour="account" className="inline-flex">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={t("accountMenuAria")}
              title={t("accountMenuAria")}
              className="rounded-full"
            >
              <span className="flex size-6 items-center justify-center rounded-full bg-[#356dff] text-[11px] font-semibold text-white">
                {initial}
              </span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuLabel className="flex flex-col gap-0.5">
              <span className="text-sm font-medium text-foreground">{user.name}</span>
              <span className="text-[11px] font-normal text-muted-foreground">{user.phone}</span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                if (window.location.pathname !== "/mcp") {
                  window.history.pushState({ mcpFromWorkspace: true }, "", "/mcp");
                  window.dispatchEvent(new Event("icad:routechange"));
                }
              }}
            >
              <KeyRound className="size-4" />
              {t("accountMcp")}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => { logout(); }}>
              <LogOut className="size-4" />
              {t("accountLogout")}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  );
}
