import React, { useState } from 'react';
import { ArrowRight, Lock, MapPin, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import type { LanguageCode } from '../types/medvault';
import { apiFetch } from '../utils/api';

const DEMO_ACCOUNTS = [
  { role: 'patient', email: 'aarav.sharma@medvault.in', label: 'Patient (Aarav Sharma)' },
  { role: 'doctor', email: 'dr.kavya@medvault.in', label: 'Doctor (Dr. Kavya Raman)' },
  { role: 'hospital_admin', email: 'hospadmin@medvault.in', label: 'Hospital Admin' },
  { role: 'super_admin', email: 'superadmin@medvault.in', label: 'Super Administrator' },
  { role: 'insurance_personnel', email: 'insurance@medvault.in', label: 'Insurance Personnel' },
  { role: 'healthcare_personnel', email: 'staff@medvault.in', label: 'Authorized Healthcare Staff' },
  { role: 'emergency_caller', email: 'emergency@medvault.in', label: 'Emergency / AR Caller' },
];

interface LandingPageProps {
  onOpenPublicGeoCare: () => void;
  authModalOpen: boolean;
  setAuthModalOpen: (v: boolean) => void;
}

export function LandingPage({ onOpenPublicGeoCare, authModalOpen, setAuthModalOpen }: LandingPageProps) {
  const { login, register } = useAuth();
  const { lang, setLang, t } = useLanguage();

  const [authMode, setAuthMode] = useState<'login' | 'register' | 'activate'>('login');
  const [email, setEmail] = useState('aarav.sharma@medvault.in');
  const [password, setPassword] = useState('DemoPass@123');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('1994-06-15');
  const [gender, setGender] = useState('Female');
  const [bloodGroup, setBloodGroup] = useState('O+');
  const [address, setAddress] = useState('');
  const [emergencyContact, setEmergencyContact] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      await login(email, password);
      setAuthModalOpen(false);
    } catch (err: any) {
      setError(err?.message || 'Sign in failed');
      if (String(err?.message || '').toLowerCase().includes('otp')) {
        setAuthMode('activate');
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function handleQuickDemo(demoEmail: string) {
    setError('');
    setSubmitting(true);
    try {
      await login(demoEmail, 'DemoPass@123');
      setAuthModalOpen(false);
    } catch (err: any) {
      setError(err?.message || 'Quick login failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await register({
        name: fullName,
        email,
        phone,
        password,
        dob,
        gender,
        blood_group: bloodGroup,
        address,
        emergency_contact: emergencyContact,
        language_pref: lang,
      });
      setAuthModalOpen(false);
    } catch (err: any) {
      setError(err?.message || 'Registration failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleActivateSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/otp/verify-activate', {
        method: 'POST',
        body: JSON.stringify({ email, otp_code: otpCode, new_password: newPassword }),
      });
      setInfoMsg(res.message);
      setAuthMode('login');
      setPassword(newPassword);
    } catch (err: any) {
      setError(err?.message || 'OTP activation failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendOtp() {
    setError('');
    setInfoMsg('');
    try {
      const res = await apiFetch<{ message: string; demoOtpPreview?: string }>('/api/auth/otp/resend', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setInfoMsg(`${res.message}${res.demoOtpPreview ? ` (Demo OTP: ${res.demoOtpPreview})` : ''}`);
    } catch (err: any) {
      setError(err?.message || 'Resend OTP failed');
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
          <a href="#top" className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            {t('app.name')}
          </a>

          <nav aria-label="Primary" className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            <a href="#features" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              {t('nav.features')}
            </a>
            <a href="#geocare" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              {t('nav.geocare')}
            </a>
            <a href="#security" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              {t('nav.security')}
            </a>
            <a href="#demo-roles" className="hover:text-slate-900 whitespace-nowrap shrink-0">
              {t('nav.demo')}
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setAuthModalOpen(true);
              }}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap shrink-0"
            >
              {t('nav.login')}
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section + Language Toolbar */}
      <section id="top" className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8 lg:py-16">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <p className="text-xs font-medium text-slate-500">
              {t('hero.kicker')} · {t('hero.fictionalNote')}
            </p>
            <div className="flex items-center gap-2">
              <label htmlFor="landing-lang" className="text-xs font-medium text-slate-600">
                Language
              </label>
              <select
                id="landing-lang"
                value={lang}
                onChange={(e) => setLang(e.target.value as LanguageCode)}
                className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800"
              >
                <option value="en">English</option>
                <option value="ta">தமிழ் (Tamil)</option>
                <option value="hi">हिन्दी (Hindi)</option>
              </select>
            </div>
          </div>

          <div className="grid items-stretch gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-center lg:col-span-6">
              <h1
                className="font-display font-bold tracking-tight text-slate-900"
                style={{ fontSize: 'clamp(2.1rem, 3.6vw, 3.3rem)', lineHeight: 1.12, textWrap: 'balance' }}
              >
                {t('hero.title')}
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">{t('hero.subtitle')}</p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setAuthModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-teal-800 whitespace-nowrap"
                >
                  <span>{t('hero.ctaPrimary')}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onOpenPublicGeoCare}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <MapPin className="h-4 w-4 text-teal-700" />
                  <span>{t('hero.ctaSecondary')}</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[280px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
                <img
                  src="/src/assets/images/hero_medvault_clinical_1794928530003.jpg"
                  alt="Clinician reviewing digital patient records in a modern hospital workspace"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Core Capabilities */}
      <section id="features" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
          {t('landing.capabilitiesTitle')}
        </h2>
        <div className="mt-6 grid gap-6 md:grid-cols-2">
          {[
            { title: t('landing.cap1Title'), desc: t('landing.cap1Desc') },
            { title: t('landing.cap2Title'), desc: t('landing.cap2Desc') },
            { title: t('landing.cap3Title'), desc: t('landing.cap3Desc') },
            { title: t('landing.cap4Title'), desc: t('landing.cap4Desc') },
          ].map((item) => (
            <div key={item.title} className="rounded-xl border border-slate-200 bg-white p-6">
              <h3 className="font-display text-base font-semibold text-slate-900">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* GeoCare Showcase */}
      <section id="geocare" className="border-y border-slate-200 bg-white">
        <div className="mx-auto grid max-w-7xl items-stretch gap-10 px-4 py-14 sm:px-6 lg:grid-cols-12 lg:px-8">
          <div className="lg:col-span-5">
            <div className="h-full min-h-[240px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100">
              <img
                src="/src/assets/images/geocare_hospital_campus_1794928529757.jpg"
                alt="Multi-specialty hospital campus served by MedVault GeoCare"
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            </div>
          </div>
          <div className="flex flex-col justify-center lg:col-span-7">
            <h2 className="font-display text-2xl font-bold tracking-tight text-slate-900">
              {t('landing.geocareTitle')}
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">{t('landing.geocareBody')}</p>
            <div className="mt-6 grid gap-4 text-xs text-slate-700 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="font-semibold text-slate-900">Google Maps + Clinics</p>
                <p className="mt-1 text-slate-600">Interactive hospital &amp; Chennai zone clinic markers with bed/bay status</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="font-semibold text-slate-900">Google Geocoding</p>
                <p className="mt-1 text-slate-600">Street address, Zone/Ward, and PIN code lookup with offline fallback</p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <p className="font-semibold text-slate-900">Google Routes + SOS</p>
                <p className="mt-1 text-slate-600">Turn-by-turn routes and 5-minute Quick SOS emergency corridors</p>
              </div>
            </div>
            <div className="mt-6">
              <button
                type="button"
                onClick={onOpenPublicGeoCare}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <MapPin className="h-4 w-4" />
                <span>{t('hero.ctaSecondary')}</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Security & Demo Roles */}
      <section id="security" className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-8 lg:grid-cols-12">
          <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5">
            <div className="flex items-center gap-2 text-teal-700">
              <ShieldCheck className="h-5 w-5" />
              <h2 className="font-display text-lg font-bold text-slate-900">{t('landing.securityTitle')}</h2>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-600">{t('landing.securityBody')}</p>
            <div className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-xs text-slate-600">
              <p>· Private off-chain document storage outside web root</p>
              <p>· Time-limited download grants & patient consent logs</p>
              <p>· Super Admin exclusive access to technical blockchain ledger & hashes</p>
            </div>
          </div>

          <div id="demo-roles" className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-slate-900">{t('auth.quickDemo')}</h2>
              <span className="font-mono text-xs text-slate-500">Password: DemoPass@123</span>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Sign directly into any of the 7 separated role dashboards to verify permissions and dedicated tabs.
            </p>
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.role}
                  type="button"
                  disabled={submitting}
                  onClick={() => handleQuickDemo(acc.email)}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-left text-xs font-medium text-slate-800 transition-colors hover:border-teal-600 hover:bg-teal-50"
                >
                  <div>
                    <div className="font-semibold text-slate-900">{acc.label}</div>
                    <div className="font-mono text-[11px] text-slate-500">{acc.email}</div>
                  </div>
                  <Lock className="h-3.5 w-3.5 shrink-0 text-teal-700" />
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white py-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <p>{t('footer.copy')}</p>
          <p>Emergency India Helplines: 112 / 108 · Demo Support: helpdesk@medvault.in</p>
        </div>
      </footer>

      {/* Auth Modal (Login / Register / OTP Activation) */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('login');
                    setError('');
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    authMode === 'login' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {t('nav.login')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setError('');
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    authMode === 'register' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {t('nav.register')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('activate');
                    setError('');
                  }}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold ${
                    authMode === 'activate' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  OTP Activate
                </button>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                aria-label="Close authentication modal"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[80vh] overflow-y-auto p-5">
              {error && (
                <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                  {error}
                </div>
              )}
              {infoMsg && (
                <div className="mb-4 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-800">
                  {infoMsg}
                </div>
              )}

              {authMode === 'login' && (
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <h2 className="font-display text-lg font-bold text-slate-900">{t('auth.signInTitle')}</h2>
                  <div>
                    <label htmlFor="login-email" className="block text-xs font-medium text-slate-700">
                      {t('auth.email')}
                    </label>
                    <input
                      id="login-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="login-pass" className="block text-xs font-medium text-slate-700">
                      {t('auth.password')}
                    </label>
                    <input
                      id="login-pass"
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {submitting ? t('common.loading') : t('auth.submitLogin')}
                  </button>

                  <div className="border-t border-slate-100 pt-3">
                    <p className="mb-2 text-xs font-semibold text-slate-700">{t('auth.quickDemo')}</p>
                    <div className="grid grid-cols-2 gap-2">
                      {DEMO_ACCOUNTS.map((d) => (
                        <button
                          key={d.role}
                          type="button"
                          onClick={() => handleQuickDemo(d.email)}
                          className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 hover:border-teal-600 hover:bg-teal-50"
                        >
                          {d.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </form>
              )}

              {authMode === 'register' && (
                <form onSubmit={handleRegisterSubmit} className="space-y-3">
                  <h2 className="font-display text-lg font-bold text-slate-900">{t('auth.registerTitle')}</h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700">
                        {t('auth.fullName')}
                      </label>
                      <input
                        id="reg-name"
                        type="text"
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700">
                        {t('auth.email')}
                      </label>
                      <input
                        id="reg-email"
                        type="email"
                        required
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-phone" className="block text-xs font-medium text-slate-700">
                        {t('auth.phone')}
                      </label>
                      <input
                        id="reg-phone"
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-pass" className="block text-xs font-medium text-slate-700">
                        {t('auth.password')}
                      </label>
                      <input
                        id="reg-pass"
                        type="password"
                        required
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-dob" className="block text-xs font-medium text-slate-700">
                        {t('auth.dob')}
                      </label>
                      <input
                        id="reg-dob"
                        type="date"
                        value={dob}
                        onChange={(e) => setDob(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label htmlFor="reg-blood" className="block text-xs font-medium text-slate-700">
                        {t('auth.bloodGroup')}
                      </label>
                      <select
                        id="reg-blood"
                        value={bloodGroup}
                        onChange={(e) => setBloodGroup(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      >
                        {['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'].map((b) => (
                          <option key={b} value={b}>
                            {b}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label htmlFor="reg-addr" className="block text-xs font-medium text-slate-700">
                      {t('auth.address')}
                    </label>
                    <input
                      id="reg-addr"
                      type="text"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="reg-emerg" className="block text-xs font-medium text-slate-700">
                      {t('auth.emergencyContact')}
                    </label>
                    <input
                      id="reg-emerg"
                      type="text"
                      value={emergencyContact}
                      onChange={(e) => setEmergencyContact(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {t('auth.submitRegister')}
                  </button>
                </form>
              )}

              {authMode === 'activate' && (
                <form onSubmit={handleActivateSubmit} className="space-y-4">
                  <h2 className="font-display text-lg font-bold text-slate-900">{t('auth.activateTitle')}</h2>
                  <p className="text-xs text-slate-600">
                    For patients imported via Excel by a Hospital Administrator: enter your email, 6-digit activation OTP, and set your password.
                  </p>
                  <div>
                    <label htmlFor="act-email" className="block text-xs font-medium text-slate-700">
                      {t('auth.email')}
                    </label>
                    <input
                      id="act-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="act-otp" className="block text-xs font-medium text-slate-700">
                      {t('auth.otpCode')}
                    </label>
                    <input
                      id="act-otp"
                      type="text"
                      required
                      maxLength={6}
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value)}
                      placeholder="123456"
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="act-pass" className="block text-xs font-medium text-slate-700">
                      {t('auth.newPassword')}
                    </label>
                    <input
                      id="act-pass"
                      type="password"
                      required
                      minLength={6}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="flex-1 rounded-lg bg-teal-700 py-2.5 text-sm font-semibold text-white hover:bg-teal-800"
                    >
                      {t('auth.submitActivate')}
                    </button>
                    <button
                      type="button"
                      onClick={handleResendOtp}
                      className="rounded-lg border border-slate-300 px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {t('auth.resendOtp')}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
