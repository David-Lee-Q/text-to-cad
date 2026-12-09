import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Check, Copy, Eye, EyeOff, KeyRound, LoaderCircle, RefreshCw, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { apiRequest } from "@/auth/authClient";
import { copyTextToClipboard } from "@/ui/clipboard";

function formatDate(value) {
  if (!value) {
    return "";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  return date.toLocaleString();
}

export default function McpSettingsPage({ onBack }) {
  const { t } = useI18n();
  const [keys, setKeys] = useState([]);
  const [config, setConfig] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState("");
  const [errorKey, setErrorKey] = useState("");
  const [newKeyName, setNewKeyName] = useState("");
  const [createdKey, setCreatedKey] = useState(null);
  const [copiedId, setCopiedId] = useState("");
  const [revealedKeys, setRevealedKeys] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setErrorKey("");
    try {
      const [keyData, configData] = await Promise.all([
        apiRequest("/api/mcp/keys"),
        apiRequest("/api/mcp/config")
      ]);
      setKeys(Array.isArray(keyData?.keys) ? keyData.keys : []);
      setConfig(configData || null);
    } catch {
      setErrorKey("mcpErrorLoad");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setCreatedKey(null);
    load();
  }, [load]);

  const endpoint = useMemo(() => {
    const path = config?.endpoint || "/api/mcp";
    try {
      return new URL(path, window.location.href).href;
    } catch {
      return path;
    }
  }, [config]);

  const configSnippet = useMemo(() => JSON.stringify({
    mcpServers: {
      icad: {
        type: "http",
        url: endpoint,
        headers: { Authorization: "Bearer <YOUR_API_KEY>" }
      }
    }
  }, null, 2), [endpoint]);

  const copy = async (id, text) => {
    try {
      await copyTextToClipboard(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((current) => (current === id ? "" : current)), 1600);
    } catch {
      setCopiedId("");
    }
  };

  const createKey = async () => {
    setBusy("create");
    setErrorKey("");
    try {
      const data = await apiRequest("/api/mcp/keys", {
        method: "POST",
        body: { name: newKeyName.trim() }
      });
      setCreatedKey(data);
      setNewKeyName("");
      await load();
    } catch {
      setErrorKey("mcpErrorCreate");
    } finally {
      setBusy("");
    }
  };

  const toggleRevealKey = async (key) => {
    if (revealedKeys[key.id]) {
      setRevealedKeys((current) => {
        const next = { ...current };
        delete next[key.id];
        return next;
      });
      return;
    }
    if (key.canReveal === false) {
      return;
    }
    setBusy(key.id);
    setErrorKey("");
    try {
      const data = await apiRequest(`/api/mcp/keys/${encodeURIComponent(key.id)}/reveal`, { method: "POST" });
      if (data?.key) {
        setRevealedKeys((current) => ({ ...current, [key.id]: data.key }));
      }
    } catch {
      setErrorKey("mcpErrorReveal");
    } finally {
      setBusy("");
    }
  };

  const rotateKey = async (id) => {
    setBusy(id);
    setErrorKey("");
    try {
      const data = await apiRequest(`/api/mcp/keys/${encodeURIComponent(id)}/rotate`, { method: "POST" });
      setCreatedKey(data);
      await load();
    } catch {
      setErrorKey("mcpErrorRotate");
    } finally {
      setBusy("");
    }
  };

  const disableKey = async (id) => {
    setBusy(id);
    setErrorKey("");
    try {
      await apiRequest(`/api/mcp/keys/${encodeURIComponent(id)}/disable`, { method: "POST" });
      await load();
    } catch {
      setErrorKey("mcpErrorDisable");
    } finally {
      setBusy("");
    }
  };

  const deleteKey = async (id) => {
    if (typeof window !== "undefined" && !window.confirm(t("mcpDeleteConfirm"))) {
      return;
    }
    setBusy(id);
    setErrorKey("");
    try {
      await apiRequest(`/api/mcp/keys/${encodeURIComponent(id)}`, { method: "DELETE" });
      if (createdKey?.record?.id === id) {
        setCreatedKey(null);
      }
      await load();
    } catch {
      setErrorKey("mcpErrorDelete");
    } finally {
      setBusy("");
    }
  };

  const goBack = () => {
    if (typeof onBack === "function") {
      onBack();
      return;
    }
    window.location.assign("/");
  };

  return (
    <div className="help-page">
      <header className="help-header">
        <div className="help-header-left">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t("helpBackToWorkspace")}
            title={t("helpBackToWorkspace")}
            onClick={goBack}
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded-sm px-2 text-xs font-medium leading-none text-muted-foreground hover:text-sidebar-foreground"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span aria-hidden="true">{t("helpBackToWorkspace")}</span>
          </Button>
        </div>
        <div className="help-header-title">
          <KeyRound className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{t("mcpTitle")}</span>
        </div>
        <div className="help-header-right" />
      </header>
      <main className="mx-auto w-full max-w-3xl space-y-4 px-5 py-6">
        <p className="text-sm text-muted-foreground">{t("mcpDescription")}</p>

        {errorKey ? (
          <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
            {t(errorKey)}
          </p>
        ) : null}

        <section className="space-y-2 rounded-xl border bg-card p-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("mcpEndpointTitle")}</h3>
          <div className="flex items-center gap-2 rounded-lg border bg-muted/40 px-3 py-2">
            <code className="min-w-0 flex-1 truncate text-xs">{endpoint}</code>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label={t("mcpCopy")}
              title={t("mcpCopy")}
              onClick={() => copy("endpoint", endpoint)}
            >
              {copiedId === "endpoint" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            </Button>
          </div>
          <p className="text-[11px] leading-relaxed text-muted-foreground">{t("mcpAuthHint")}</p>
        </section>

        <section className="space-y-3 rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("mcpKeysTitle")}</h3>
            <Button type="button" size="sm" variant="ghost" onClick={load} disabled={loading}>
              <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} />
              {t("mcpRefresh")}
            </Button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={newKeyName}
              onChange={(event) => setNewKeyName(event.target.value)}
              placeholder={t("mcpKeyNamePlaceholder")}
              maxLength={40}
              className="h-9"
            />
            <Button type="button" onClick={createKey} disabled={busy === "create"} className="h-9 shrink-0">
              {busy === "create" ? <LoaderCircle className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
              {t("mcpCreateKey")}
            </Button>
          </div>

          {createdKey?.key ? (
            <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
              <p className="text-xs font-semibold">{t("mcpKeyCreatedWarning")}</p>
              <div className="mt-2 flex items-center gap-2">
                <code className="min-w-0 flex-1 break-all rounded bg-white/70 px-2 py-1.5 text-[11px]">{createdKey.key}</code>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label={t("mcpCopy")}
                  title={t("mcpCopy")}
                  onClick={() => copy("created", createdKey.key)}
                >
                  {copiedId === "created" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                </Button>
              </div>
            </div>
          ) : null}

          {keys.length === 0 ? (
            <p className="rounded-lg border border-dashed px-3 py-6 text-center text-xs text-muted-foreground">
              {loading ? t("mcpLoading") : t("mcpNoKeys")}
            </p>
          ) : (
            <ul className="space-y-2">
              {keys.map((key) => (
                <li key={key.id} className="rounded-lg border bg-card px-3 py-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{key.name}</span>
                    <Badge variant={key.disabled ? "secondary" : "outline"}>
                      {key.disabled ? t("mcpKeyDisabled") : t("mcpKeyActive")}
                    </Badge>
                    <code className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">{key.prefix}...</code>
                    <div className="ml-auto flex items-center gap-1">
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        aria-label={revealedKeys[key.id] ? t("mcpHide") : t("mcpReveal")}
                        title={key.canReveal === false ? t("mcpRevealUnavailable") : t("mcpReveal")}
                        onClick={() => toggleRevealKey(key)}
                        disabled={busy === key.id || key.canReveal === false}
                        className={key.canReveal === false ? "text-muted-foreground/50" : undefined}
                      >
                        {revealedKeys[key.id] ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                        {revealedKeys[key.id] ? t("mcpHide") : t("mcpReveal")}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        onClick={() => rotateKey(key.id)}
                        disabled={busy === key.id}
                      >
                        {t("mcpRotate")}
                      </Button>
                      {key.disabled ? null : (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          onClick={() => disableKey(key.id)}
                          disabled={busy === key.id}
                        >
                          {t("mcpDisable")}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={t("mcpDelete")}
                        title={t("mcpDelete")}
                        onClick={() => deleteKey(key.id)}
                        disabled={busy === key.id}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                  {revealedKeys[key.id] ? (
                    <div className="mt-2 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-2 py-1.5 text-amber-900">
                      <code className="min-w-0 flex-1 break-all text-[11px]">{revealedKeys[key.id]}</code>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        aria-label={t("mcpCopy")}
                        title={t("mcpCopy")}
                        onClick={() => copy(`revealed-${key.id}`, revealedKeys[key.id])}
                      >
                        {copiedId === `revealed-${key.id}` ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      </Button>
                    </div>
                  ) : null}
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    {t("mcpKeyCreatedAt")}: {formatDate(key.createdAt)}
                    {key.lastUsedAt ? ` · ${t("mcpKeyLastUsed")}: ${formatDate(key.lastUsedAt)}` : ` · ${t("mcpKeyNever")}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-2 rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("mcpConfigTitle")}</h3>
            <Button
              type="button"
              size="xs"
              variant="ghost"
              onClick={() => copy("config", configSnippet)}
            >
              {copiedId === "config" ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
              {t("mcpCopy")}
            </Button>
          </div>
          <pre className="max-h-56 overflow-auto rounded-lg border bg-muted/50 p-3 text-[11px] leading-relaxed">
            <code>{configSnippet}</code>
          </pre>
          <p className="text-[11px] leading-relaxed text-muted-foreground">{t("mcpConfigHint")}</p>
        </section>

        <section className="space-y-2 rounded-xl border bg-card p-5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("mcpToolsTitle")}</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {(config?.tools || []).map((tool) => (
              <li key={tool.name} className="rounded-lg border bg-card px-3 py-2">
                <code className="text-xs font-semibold">{tool.name}</code>
                <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">{tool.description}</p>
              </li>
            ))}
          </ul>
        </section>
      </main>
    </div>
  );
}
