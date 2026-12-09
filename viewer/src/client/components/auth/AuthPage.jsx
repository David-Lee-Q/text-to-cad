import { useEffect, useMemo, useState } from "react";
import {
  Check,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/i18n";
import { useAuth } from "@/auth/AuthProvider";
import { LANG_EN, LANG_ZH } from "@/i18n";
import brandLogoUrl from "@/assets/brand-logo.png";
import "./auth.css";

const BACKDROPS = [
  "radial-gradient(1000px 700px at 18% 18%, rgba(59, 130, 246, 0.4), transparent 60%), linear-gradient(135deg, #040814 0%, #0a1a38 52%, #071229 100%)",
  "radial-gradient(900px 620px at 78% 22%, rgba(34, 211, 238, 0.34), transparent 62%), linear-gradient(145deg, #030712 0%, #0b2036 48%, #04101f 100%)",
  "repeating-linear-gradient(135deg, rgba(255, 255, 255, 0.05) 0 2px, transparent 2px 18px), radial-gradient(880px 620px at 24% 74%, rgba(53, 109, 255, 0.38), transparent 60%), linear-gradient(160deg, #050b1a 0%, #081a35 55%, #040a18 100%)",
  "radial-gradient(760px 560px at 68% 68%, rgba(99, 102, 241, 0.36), transparent 60%), radial-gradient(620px 460px at 20% 24%, rgba(6, 182, 212, 0.28), transparent 62%), linear-gradient(120deg, #04070f 0%, #0a1630 50%, #050d1d 100%)",
  "repeating-linear-gradient(90deg, rgba(255, 255, 255, 0.045) 0 1px, transparent 1px 64px), radial-gradient(900px 640px at 12% 52%, rgba(37, 99, 235, 0.42), transparent 62%), linear-gradient(150deg, #03101f 0%, #061527 52%, #020a15 100%)",
  "radial-gradient(820px 600px at 82% 32%, rgba(56, 189, 248, 0.3), transparent 60%), radial-gradient(700px 520px at 30% 82%, rgba(79, 70, 229, 0.34), transparent 62%), linear-gradient(140deg, #050c1b 0%, #0a1d3a 46%, #030a16 100%)"
];

const ERROR_KEYS = {
  invalid_name: "authErrorNameRequired",
  invalid_phone: "authErrorPhoneInvalid",
  invalid_email: "authErrorEmailInvalid",
  weak_password: "authErrorPasswordShort",
  password_mismatch: "authErrorPasswordMismatch",
  agreement_required: "authErrorAgreement",
  invalid_credentials: "authErrorInvalidCredentials",
  phone_exists: "authErrorPhoneExists",
  email_exists: "authErrorEmailExists",
  rate_limited: "authErrorRateLimited",
  unauthorized: "authErrorSessionExpired"
};

const PHONE_PATTERN = /^1[3-9]\d{9}$/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

function AuthBackdrop({ activeIndex }) {
  return (
    <div className="auth-backdrop" aria-hidden="true">
      {BACKDROPS.map((background, index) => (
        <div
          key={background}
          className={`auth-backdrop-layer ${index === activeIndex ? "is-active" : ""}`}
          style={{ backgroundImage: background }}
        />
      ))}
      <div className="auth-backdrop-grid" />
      <div className="auth-backdrop-shade" />
    </div>
  );
}

function FieldLabel({ children }) {
  return <span className="mb-1.5 block text-xs font-medium text-slate-600">{children}</span>;
}

export default function AuthPage() {
  const { t, lang, setLang } = useI18n();
  const { login, register } = useAuth();
  const [mode, setMode] = useState("login");
  const [activeIndex, setActiveIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState("");
  const [forgotHint, setForgotHint] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({
    identifier: "",
    password: "",
    name: "",
    phone: "",
    email: "",
    organization: "",
    confirmPassword: "",
    agreement: false
  });

  useEffect(() => {
    if (typeof window === "undefined" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setActiveIndex((current) => (current + 1) % BACKDROPS.length);
    }, 8000);
    return () => window.clearInterval(timer);
  }, []);

  const isRegister = mode === "register";

  const updateField = (key) => (event) => {
    const value = event.target.type === "checkbox" ? event.target.checked : event.target.value;
    setForm((current) => ({ ...current, [key]: value }));
  };

  const switchMode = (nextMode) => {
    setMode(nextMode);
    setErrorKey("");
    setForgotHint(false);
    setShowPassword(false);
  };

  const inputClass = "h-10 border-slate-300/80 bg-white/90 text-slate-900 placeholder:text-slate-400 focus-visible:border-[#356dff] focus-visible:ring-[#356dff]/25";

  const validate = useMemo(() => () => {
    if (!isRegister) {
      if (!form.identifier.trim() || !form.password) {
        return "authErrorCredentialsRequired";
      }
      return "";
    }
    if (!form.name.trim()) {
      return "authErrorNameRequired";
    }
    if (!PHONE_PATTERN.test(form.phone.replace(/\D/gu, ""))) {
      return "authErrorPhoneInvalid";
    }
    if (form.email.trim() && !EMAIL_PATTERN.test(form.email.trim())) {
      return "authErrorEmailInvalid";
    }
    if (form.password.length < 6) {
      return "authErrorPasswordShort";
    }
    if (form.password !== form.confirmPassword) {
      return "authErrorPasswordMismatch";
    }
    if (!form.agreement) {
      return "authErrorAgreement";
    }
    return "";
  }, [form, isRegister]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (busy) {
      return;
    }
    const validationKey = validate();
    if (validationKey) {
      setErrorKey(validationKey);
      return;
    }
    setBusy(true);
    setErrorKey("");
    try {
      if (isRegister) {
        await register({
          name: form.name.trim(),
          phone: form.phone.replace(/\D/gu, ""),
          email: form.email.trim(),
          organization: form.organization.trim(),
          password: form.password,
          confirmPassword: form.confirmPassword,
          agreement: true
        });
      } else {
        await login(form.identifier.trim(), form.password);
      }
    } catch (error) {
      setErrorKey(ERROR_KEYS[error?.code] || "authErrorGeneric");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-shell text-slate-900">
      <AuthBackdrop activeIndex={activeIndex} />

      <div className="relative z-10 flex min-h-svh flex-col">
        <div className="flex items-center justify-between px-5 pt-6 sm:px-8">
          <div className="flex items-center gap-3 lg:hidden">
            <img src={brandLogoUrl} alt="COSMO" className="h-5 w-auto invert" />
            <span className="h-4 w-px bg-white/30" aria-hidden="true" />
            <span className="text-lg font-semibold tracking-tight text-white">iCAD</span>
          </div>
          <div className="ml-auto flex items-center gap-1 rounded-full border border-white/20 bg-white/10 p-1 text-xs font-medium text-white/80 backdrop-blur">
            <button
              type="button"
              onClick={() => setLang(LANG_EN)}
              className={`rounded-full px-2.5 py-1 transition ${lang === LANG_EN ? "bg-white text-slate-900" : "hover:text-white"}`}
              aria-pressed={lang === LANG_EN}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => setLang(LANG_ZH)}
              className={`rounded-full px-2.5 py-1 transition ${lang === LANG_ZH ? "bg-white text-slate-900" : "hover:text-white"}`}
              aria-pressed={lang === LANG_ZH}
            >
              中文
            </button>
          </div>
        </div>

        <div className="mx-auto grid w-full max-w-6xl flex-1 items-center gap-10 px-5 py-8 sm:px-8 lg:grid-cols-2 lg:gap-16 lg:py-12">
          <section className="hidden max-w-xl text-white lg:block">
            <div className="mb-7">
              <div className="flex items-center gap-4">
                <img src={brandLogoUrl} alt="COSMO" className="h-7 w-auto shrink-0 invert" />
                <span className="h-6 w-px bg-white/25" aria-hidden="true" />
                <p className="text-xl font-semibold tracking-tight">iCAD</p>
              </div>
              <p className="mt-2 text-xs uppercase tracking-[0.22em] text-white/55">{t("authBadge")}</p>
            </div>
            <h1 className="text-4xl font-semibold leading-[1.12] tracking-tight sm:text-5xl">
              {t("authTitleA")}
              <br />
              <span className="bg-gradient-to-r from-sky-300 via-blue-200 to-white bg-clip-text text-transparent">
                {t("authTitleB")}
              </span>
            </h1>
            <p className="mt-5 max-w-md text-sm leading-relaxed text-white/70">{t("authSubtitle")}</p>
            <ul className="mt-8 space-y-3 text-sm text-white/80">
              {["authPoint1", "authPoint2", "authPoint3"].map((key) => (
                <li key={key} className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/5 px-4 py-3 backdrop-blur-sm">
                  <span className="flex size-6 items-center justify-center rounded-full bg-sky-400/20 text-sky-300">
                    <Check className="size-3.5" aria-hidden="true" />
                  </span>
                  {t(key)}
                </li>
              ))}
            </ul>
            <div className="mt-9 grid max-w-md grid-cols-3 gap-3 text-center">
              {[
                ["authStatFormatsValue", "authStatFormatsLabel"],
                ["authStatLocalValue", "authStatLocalLabel"],
                ["authStatMcpValue", "authStatMcpLabel"]
              ].map(([valueKey, labelKey]) => (
                <div key={valueKey} className="rounded-xl border border-white/10 bg-white/5 px-3 py-4 backdrop-blur-sm">
                  <p className="text-lg font-semibold text-white">{t(valueKey)}</p>
                  <p className="mt-1 text-[11px] leading-tight text-white/55">{t(labelKey)}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mx-auto w-full max-w-[440px]">
            <div className="auth-glass rounded-[28px] p-6 sm:p-8">
              <div className="mb-6 grid grid-cols-2 border-b border-slate-300/70" role="tablist" aria-label={t("authTabsAria")}>
                {[
                  ["login", "authLoginTab"],
                  ["register", "authRegisterTab"]
                ].map(([value, key]) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={mode === value}
                    onClick={() => switchMode(value)}
                    className={`relative pb-3 text-sm font-medium transition ${mode === value ? "text-slate-900" : "text-slate-500 hover:text-slate-700"}`}
                  >
                    {t(key)}
                    <span className={`absolute inset-x-0 -bottom-px mx-auto h-0.5 rounded-full bg-[#356dff] transition-opacity ${mode === value ? "opacity-100" : "opacity-0"}`} />
                  </button>
                ))}
              </div>

              <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                {isRegister ? (
                  <>
                    <label className="block">
                      <FieldLabel>{t("authNameLabel")}</FieldLabel>
                      <Input
                        value={form.name}
                        onChange={updateField("name")}
                        placeholder={t("authNamePlaceholder")}
                        autoComplete="name"
                        maxLength={30}
                        className={inputClass}
                      />
                    </label>
                    <label className="block">
                      <FieldLabel>{t("authPhoneLabel")}</FieldLabel>
                      <Input
                        value={form.phone}
                        onChange={updateField("phone")}
                        placeholder={t("authPhonePlaceholder")}
                        inputMode="numeric"
                        maxLength={11}
                        autoComplete="tel"
                        className={inputClass}
                      />
                    </label>
                    <label className="block">
                      <FieldLabel>{t("authEmailLabel")}</FieldLabel>
                      <Input
                        type="email"
                        value={form.email}
                        onChange={updateField("email")}
                        placeholder={t("authEmailPlaceholder")}
                        autoComplete="email"
                        className={inputClass}
                      />
                    </label>
                    <label className="block">
                      <FieldLabel>{t("authOrganizationLabel")}</FieldLabel>
                      <Input
                        value={form.organization}
                        onChange={updateField("organization")}
                        placeholder={t("authOrganizationPlaceholder")}
                        autoComplete="organization"
                        maxLength={60}
                        className={inputClass}
                      />
                    </label>
                  </>
                ) : (
                  <label className="block">
                    <FieldLabel>{t("authIdentifierLabel")}</FieldLabel>
                    <Input
                      value={form.identifier}
                      onChange={updateField("identifier")}
                      placeholder={t("authIdentifierPlaceholder")}
                      autoComplete="username"
                      className={inputClass}
                    />
                  </label>
                )}

                <label className="block">
                  <FieldLabel>{t("authPasswordLabel")}</FieldLabel>
                  <div className="relative">
                    <Input
                      type={showPassword ? "text" : "password"}
                      value={form.password}
                      onChange={updateField("password")}
                      placeholder={t("authPasswordPlaceholder")}
                      autoComplete={isRegister ? "new-password" : "current-password"}
                      className={`${inputClass} pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((current) => !current)}
                      aria-label={showPassword ? t("authHidePassword") : t("authShowPassword")}
                      className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 transition hover:text-slate-700"
                    >
                      {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                    </button>
                  </div>
                </label>

                {isRegister ? (
                  <>
                    <label className="block">
                      <FieldLabel>{t("authConfirmLabel")}</FieldLabel>
                      <Input
                        type={showPassword ? "text" : "password"}
                        value={form.confirmPassword}
                        onChange={updateField("confirmPassword")}
                        placeholder={t("authConfirmPlaceholder")}
                        autoComplete="new-password"
                        className={inputClass}
                      />
                    </label>
                    <label className="flex items-start gap-2.5 text-xs leading-relaxed text-slate-600">
                      <input
                        type="checkbox"
                        checked={form.agreement}
                        onChange={updateField("agreement")}
                        className="mt-0.5 size-4 shrink-0 rounded border-slate-300 accent-[#356dff]"
                      />
                      <span>
                        {t("authAgreementPrefix")}
                        <span className="mx-1 font-medium text-[#1f4ef5]">{t("authAgreementLink")}</span>
                        {t("authAgreementSuffix")}
                      </span>
                    </label>
                  </>
                ) : (
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-1.5 text-slate-500">
                      <LockKeyhole className="size-3.5" aria-hidden="true" />
                      {t("authSecureHint")}
                    </span>
                    <button
                      type="button"
                      onClick={() => setForgotHint(true)}
                      className="font-medium text-[#1f4ef5] hover:underline"
                    >
                      {t("authForgotPassword")}
                    </button>
                  </div>
                )}

                {forgotHint && !isRegister ? (
                  <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">
                    {t("authForgotHint")}
                  </p>
                ) : null}

                <div aria-live="polite" className={errorKey ? "" : "hidden"}>
                  {errorKey ? (
                    <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                      {t(errorKey)}
                    </p>
                  ) : null}
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="group flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-[#356dff] text-sm font-semibold text-white shadow-lg shadow-[#356dff]/30 transition hover:bg-[#1f4ef5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#356dff]/50 disabled:cursor-not-allowed disabled:opacity-70"
                >
                  {busy ? <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> : null}
                  {busy
                    ? (isRegister ? t("authCreatingAccount") : t("authSigningIn"))
                    : (isRegister ? t("authCreateAccount") : t("authSignIn"))}
                </button>
              </form>
            </div>

            <p className="mt-4 text-center text-[11px] text-white/50 lg:hidden">
              {t("authMobileHint")}
            </p>
          </section>
        </div>

        <div className="flex items-center justify-center gap-2 pb-6 lg:justify-end lg:pr-10" aria-hidden="true">
          {BACKDROPS.map((background, index) => (
            <span
              key={background}
              className={`auth-dot ${index === activeIndex ? "is-active" : ""}`}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
