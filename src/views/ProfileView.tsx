import { useEffect, useRef, useState } from 'react';
import {
  AtSign,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Github,
  Globe,
  Link2,
  Loader2,
  LogOut,
  MapPin,
  Save,
  ShieldCheck,
  Unlink,
  User,
} from 'lucide-react';
import type { SamayState, SocialConnection, SocialPlatform } from '../../shared/types';
import { samayApi } from '../lib/api';
import {
  signInWithGoogleAccount,
  signOutGoogleDrive,
  useGoogleAccount,
} from '../lib/googleDrive';

interface ProfileViewProps {
  state: SamayState;
  onStateChange: (next: SamayState) => void;
}

const DEV_CALLBACK_URL =
  'https://ais-dev-u67bekn3rdbhhm437naftj-261345936285.asia-east1.run.app/auth/github/callback';
const SHARED_CALLBACK_URL =
  'https://ais-pre-u67bekn3rdbhhm437naftj-261345936285.asia-east1.run.app/auth/github/callback';

const PLATFORM_META: Record<
  SocialPlatform,
  { accent: string; placeholderHandle: string; placeholderUrl: string }
> = {
  github: {
    accent: 'from-slate-800 to-slate-950 text-white',
    placeholderHandle: '@username',
    placeholderUrl: 'https://github.com/username',
  },
  x: {
    accent: 'from-zinc-800 to-black text-white',
    placeholderHandle: '@handle',
    placeholderUrl: 'https://x.com/handle',
  },
  linkedin: {
    accent: 'from-sky-600 to-blue-700 text-white',
    placeholderHandle: 'in/your-name',
    placeholderUrl: 'https://linkedin.com/in/your-name',
  },
  instagram: {
    accent: 'from-pink-500 via-rose-500 to-amber-500 text-white',
    placeholderHandle: '@handle',
    placeholderUrl: 'https://instagram.com/handle',
  },
  youtube: {
    accent: 'from-red-600 to-rose-700 text-white',
    placeholderHandle: '@channel',
    placeholderUrl: 'https://youtube.com/@channel',
  },
  discord: {
    accent: 'from-indigo-500 to-violet-600 text-white',
    placeholderHandle: 'username',
    placeholderUrl: 'https://discord.com/users/your-id',
  },
  tiktok: {
    accent: 'from-slate-900 to-teal-700 text-white',
    placeholderHandle: '@creator',
    placeholderUrl: 'https://tiktok.com/@creator',
  },
  threads: {
    accent: 'from-neutral-800 to-neutral-950 text-white',
    placeholderHandle: '@handle',
    placeholderUrl: 'https://threads.net/@handle',
  },
  telegram: {
    accent: 'from-sky-400 to-blue-500 text-white',
    placeholderHandle: '@username',
    placeholderUrl: 'https://t.me/username',
  },
  website: {
    accent: 'from-emerald-500 to-teal-600 text-white',
    placeholderHandle: 'yourdomain.com',
    placeholderUrl: 'https://yourdomain.com',
  },
};

export function ProfileView({ state, onStateChange }: ProfileViewProps) {
  const profile = state.settings.userProfile;
  const gh = state.githubAccount;

  const [name, setName] = useState(profile.name);
  const [handle, setHandle] = useState(profile.handle);
  const [email, setEmail] = useState(profile.email);
  const [role, setRole] = useState(profile.role);
  const [location, setLocation] = useState(profile.location);
  const [website, setWebsite] = useState(profile.website);
  const [bio, setBio] = useState(profile.bio);
  const [workingStyle, setWorkingStyle] = useState(profile.workingStyle);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);

  const [savingProfile, setSavingProfile] = useState(false);
  const [profileNotice, setProfileNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Google & GitHub OAuth state
  const googleAccount = useGoogleAccount();
  const [googleLoading, setGoogleLoading] = useState(false);
  const [ghLoading, setGhLoading] = useState(false);
  const [ghSetupNote, setGhSetupNote] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  // Social editing state
  const [editingSocialId, setEditingSocialId] = useState<string | null>(null);
  const [socialHandle, setSocialHandle] = useState('');
  const [socialUrl, setSocialUrl] = useState('');
  const [savingSocial, setSavingSocial] = useState(false);

  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  // Sync local profile form when GitHub OAuth hydrates fresh profile data
  useEffect(() => {
    setName(profile.name);
    setHandle(profile.handle);
    setEmail(profile.email);
    setRole(profile.role);
    setLocation(profile.location);
    setWebsite(profile.website);
    setBio(profile.bio);
    setWorkingStyle(profile.workingStyle);
    setAvatarUrl(profile.avatarUrl);
  }, [profile]);

  // Listen for GitHub OAuth popup postMessage
  useEffect(() => {
    const onMessage = async (event: MessageEvent) => {
      const origin = event.origin || '';
      const allowedOrigin =
        origin.endsWith('.run.app') ||
        origin.includes('localhost') ||
        origin === window.location.origin;
      if (!allowedOrigin) return;

      const data = event.data as { type?: string; message?: string } | undefined;
      if (data?.type === 'GITHUB_OAUTH_SUCCESS') {
        setGhLoading(false);
        setGhSetupNote(null);
        try {
          const fresh = await samayApi.getState();
          onStateChange(fresh);
          setProfileNotice({ kind: 'ok', text: data.message || 'Connected GitHub account.' });
        } catch {
          // ignore
        }
      } else if (data?.type === 'GITHUB_OAUTH_ERROR') {
        setGhLoading(false);
        setProfileNotice({
          kind: 'err',
          text: data.message || 'GitHub authentication was cancelled or failed.',
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [onStateChange]);

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.8 * 1024 * 1024) {
      setProfileNotice({ kind: 'err', text: 'Avatar image must be under 1.8 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result || '');
      if (result.startsWith('data:image/')) {
        setAvatarUrl(result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileNotice(null);
    try {
      const { state: next } = await samayApi.updateProfile({
        name,
        handle,
        email,
        role,
        location,
        website,
        bio,
        workingStyle,
        avatarUrl,
      });
      onStateChange(next);
      setProfileNotice({ kind: 'ok', text: 'Profile saved and synced across SAMAY.' });
    } catch (err) {
      setProfileNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to save profile.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleGitHubSignIn = async () => {
    setGhLoading(true);
    setGhSetupNote(null);
    setProfileNotice(null);
    try {
      const resp = await samayApi.getGitHubAuthUrl();
      if (!resp.configured || !resp.url) {
        setGhLoading(false);
        setGhSetupNote(
          resp.message ||
            'Add GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in AI Studio Secrets to enable real GitHub sign-in.'
        );
        return;
      }
      const popup = window.open(
        resp.url,
        'samay_github_oauth',
        'width=600,height=720,scrollbars=yes,resizable=yes'
      );
      if (!popup) {
        setGhLoading(false);
        setProfileNotice({
          kind: 'err',
          text: 'Popup was blocked by the browser. Please allow popups for GitHub OAuth sign-in.',
        });
      }
    } catch (err) {
      setGhLoading(false);
      setProfileNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to initiate GitHub OAuth.',
      });
    }
  };

  const handleGitHubSignOut = async () => {
    setGhLoading(true);
    try {
      const { state: next } = await samayApi.logoutGitHub();
      onStateChange(next);
      setProfileNotice({ kind: 'ok', text: 'Signed out of GitHub.' });
    } finally {
      setGhLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    setProfileNotice(null);
    try {
      const { user } = await signInWithGoogleAccount();
      const { state: next } = await samayApi.updateProfile({
        name: user.displayName || profile.name,
        email: user.email || profile.email,
        avatarUrl: user.photoURL || profile.avatarUrl,
      });
      onStateChange(next);
      setProfileNotice({
        kind: 'ok',
        text: `Signed in with Google (${user.email || user.displayName || 'Account synced'}).`,
      });
    } catch (err) {
      setProfileNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.',
      });
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setGoogleLoading(true);
    setProfileNotice(null);
    try {
      await signOutGoogleDrive();
      setProfileNotice({ kind: 'ok', text: 'Signed out of Google.' });
    } finally {
      setGoogleLoading(false);
    }
  };

  const beginEditSocial = (soc: SocialConnection) => {
    setEditingSocialId(soc.id);
    setSocialHandle(soc.handle || '');
    setSocialUrl(soc.url || '');
  };

  const handleSaveSocial = async (soc: SocialConnection, connected: boolean) => {
    setSavingSocial(true);
    setProfileNotice(null);
    try {
      const { state: next } = await samayApi.updateSocial(soc.id, {
        handle: socialHandle.trim(),
        url: socialUrl.trim(),
        connected,
      });
      onStateChange(next);
      setEditingSocialId(null);
      setProfileNotice({
        kind: 'ok',
        text: connected ? `Connected ${soc.label}.` : `Disconnected ${soc.label}.`,
      });
    } catch (err) {
      setProfileNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Could not update social connection.',
      });
    } finally {
      setSavingSocial(false);
    }
  };

  const copyCallback = (url: string) => {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedUrl(url);
    setTimeout(() => setCopiedUrl(null), 1800);
  };

  const connectedCount = state.socials.filter((s) => s.connected).length;

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6 space-y-6">
      {/* Header Banner */}
      <section className="samay-glass rounded-3xl p-6 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="relative group shrink-0">
            <img
              src={avatarUrl || '/src/assets/images/avatar_samay_user_1795820807727.jpg'}
              alt={name}
              referrerPolicy="no-referrer"
              className="w-20 h-20 rounded-2xl object-cover border-2 border-white dark:border-emerald-400/40 shadow-lg"
            />
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              aria-label="Upload profile photo"
              className="absolute -bottom-2 -right-2 w-8 h-8 rounded-xl bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center shadow-md hover:scale-105 transition-transform cursor-pointer"
            >
              <Camera className="w-4 h-4" />
            </button>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={handleAvatarUpload}
              className="hidden"
            />
          </div>

          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-emerald-50">
                {profile.name}
              </h1>
              {googleAccount.user && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Google Connected</span>
                </span>
              )}
              {gh?.connected && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>GitHub Verified</span>
                </span>
              )}
            </div>
            <p className="text-sm text-slate-600 dark:text-emerald-200/80">
              @{profile.handle} · {profile.role}
            </p>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-emerald-200/65">
              {profile.location && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  <span>{profile.location}</span>
                </span>
              )}
              <span className="font-mono tabular-nums">
                {connectedCount} / {state.socials.length} social accounts connected
              </span>
            </div>
          </div>
        </div>

        {/* Primary Google & GitHub Sign-In Actions */}
        <div className="w-full md:w-auto flex flex-wrap items-center md:justify-end gap-2">
          {googleAccount.user ? (
            <button
              type="button"
              disabled={googleLoading}
              onClick={() => void handleGoogleSignOut()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium samay-card text-slate-700 dark:text-emerald-100 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-300 whitespace-nowrap cursor-pointer"
            >
              {googleLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <LogOut className="w-3.5 h-3.5" />
              )}
              <span>Sign out Google</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={googleLoading}
              onClick={() => void handleGoogleSignIn()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-medium bg-white text-[#1f1f1f] border border-[#747775]/45 hover:bg-slate-50 shadow-sm transition-colors whitespace-nowrap cursor-pointer"
            >
              {googleLoading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-600" />
              ) : (
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
              )}
              <span>Sign in with Google</span>
            </button>
          )}

          {gh?.connected ? (
            <div className="flex items-center gap-2">
              <a
                href={gh.profileUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-900 text-white dark:bg-emerald-500/20 dark:text-emerald-100 dark:border dark:border-emerald-400/30 hover:opacity-90 whitespace-nowrap"
              >
                <Github className="w-4 h-4" />
                <span>@{gh.login}</span>
                <ExternalLink className="w-3.5 h-3.5 opacity-70" />
              </a>
              <button
                type="button"
                disabled={ghLoading}
                onClick={() => void handleGitHubSignOut()}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium samay-card text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 whitespace-nowrap cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              disabled={ghLoading}
              onClick={() => void handleGitHubSignIn()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-slate-900 text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 transition-all whitespace-nowrap cursor-pointer"
            >
              {ghLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Github className="w-4 h-4" />
              )}
              <span>Sign in with GitHub</span>
            </button>
          )}
        </div>
      </section>

      {profileNotice && (
        <div
          className={`rounded-2xl px-4 py-3 text-xs font-medium ${
            profileNotice.kind === 'ok'
              ? 'bg-emerald-500/12 text-emerald-800 dark:text-emerald-200 border border-emerald-500/25'
              : 'bg-rose-500/12 text-rose-700 dark:text-rose-200 border border-rose-500/25'
          }`}
        >
          {profileNotice.text}
        </div>
      )}

      {/* GitHub Connected Summary OR OAuth Callback Configuration Helper */}
      {gh?.connected ? (
        <section className="samay-card rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <img
              src={gh.avatarUrl}
              alt={gh.login}
              referrerPolicy="no-referrer"
              className="w-12 h-12 rounded-xl object-cover border border-slate-200 dark:border-emerald-400/25"
            />
            <div>
              <div className="text-sm font-semibold text-slate-900 dark:text-emerald-50">
                GitHub Account Connected · @{gh.login}
              </div>
              <p className="text-xs text-slate-500 dark:text-emerald-200/70">
                {gh.bio || 'Authenticated via GitHub OAuth 2.0 popup flow.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-6 font-mono text-xs tabular-nums">
            <div>
              <div className="text-lg font-bold text-slate-900 dark:text-emerald-50">
                {gh.publicRepos}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-emerald-200/65">Public Repos</div>
            </div>
            <div>
              <div className="text-lg font-bold text-slate-900 dark:text-emerald-50">
                {gh.followers}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-emerald-200/65">Followers</div>
            </div>
          </div>
        </section>
      ) : (
        ghSetupNote && (
          <section className="samay-card rounded-2xl p-5 space-y-3 border-amber-400/40">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-emerald-50">
              <Github className="w-4 h-4" />
              <span>Configure GitHub OAuth App Credentials</span>
            </div>
            <p className="text-xs text-slate-600 dark:text-emerald-200/80 leading-relaxed">
              {ghSetupNote} Register a GitHub OAuth App with either of your AI Studio callback URLs
              below, then add <code className="font-mono">GITHUB_CLIENT_ID</code> and{' '}
              <code className="font-mono">GITHUB_CLIENT_SECRET</code> in Secrets:
            </p>
            <div className="space-y-2">
              {[
                { label: 'Dev Callback URL', url: DEV_CALLBACK_URL },
                { label: 'Shared Callback URL', url: SHARED_CALLBACK_URL },
              ].map((entry) => (
                <div
                  key={entry.label}
                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-900/5 dark:bg-[#04140E] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-slate-700 dark:text-emerald-200 mr-2">
                      {entry.label}:
                    </span>
                    <code className="font-mono text-[11px] text-slate-600 dark:text-emerald-300 break-all">
                      {entry.url}
                    </code>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyCallback(entry.url)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg samay-card text-[11px] font-medium shrink-0 cursor-pointer"
                  >
                    {copiedUrl === entry.url ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-500" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              ))}
            </div>
          </section>
        )
      )}

      {/* Two-Column Body: Editable User Profile + All Social Media Connect */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Profile Details Form */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-5 samay-glass rounded-3xl p-5 space-y-4 h-fit"
        >
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-emerald-50">
            <User className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
            <span>Personal Profile</span>
          </div>

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                Full Name
              </label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-xl px-3 py-2 text-sm bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none focus:border-sky-400 dark:focus:border-emerald-400"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                  Handle
                </label>
                <div className="relative">
                  <AtSign className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    value={handle}
                    onChange={(e) => setHandle(e.target.value)}
                    className="w-full rounded-xl pl-8 pr-3 py-2 text-sm bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                  Location
                </label>
                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="w-full rounded-xl px-3 py-2 text-sm bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl px-3 py-2 text-sm bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                Role / Title
              </label>
              <input
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="w-full rounded-xl px-3 py-2 text-sm bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                Website
              </label>
              <div className="relative">
                <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="https://yourdomain.com"
                  className="w-full rounded-xl pl-8 pr-3 py-2 text-sm bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                Bio
              </label>
              <textarea
                rows={3}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full rounded-xl px-3 py-2 text-sm bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-emerald-200/75 mb-1">
                AI Working Style
              </label>
              <input
                value={workingStyle}
                onChange={(e) => setWorkingStyle(e.target.value)}
                className="w-full rounded-xl px-3 py-2 text-sm bg-white/85 dark:bg-[#051811]/85 border border-slate-200/80 dark:border-emerald-400/20 text-slate-900 dark:text-emerald-50 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 disabled:opacity-50 cursor-pointer"
          >
            <Save className="w-4 h-4" />
            <span>{savingProfile ? 'Saving Profile...' : 'Save Profile'}</span>
          </button>
        </form>

        {/* All Social Media Connections Hub */}
        <section className="lg:col-span-7 samay-glass rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-emerald-50">
              <Link2 className="w-4 h-4 text-[#0E3A5D] dark:text-emerald-400" />
              <span>Connected Social Media Accounts</span>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-emerald-200/65">
              {connectedCount} active
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {state.socials.map((soc) => {
              const meta = PLATFORM_META[soc.platform];
              const isEditing = editingSocialId === soc.id;

              return (
                <div
                  key={soc.id}
                  className={`rounded-2xl p-4 border transition-all space-y-3 ${
                    soc.connected
                      ? 'bg-white/90 dark:bg-emerald-950/45 border-emerald-400/40'
                      : 'samay-card'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-9 h-9 rounded-xl bg-gradient-to-br ${meta.accent} flex items-center justify-center text-xs font-bold shrink-0 shadow-sm`}
                      >
                        {soc.platform === 'github' ? (
                          <Github className="w-4 h-4" />
                        ) : (
                          soc.label.slice(0, 2).toUpperCase()
                        )}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-emerald-50">
                          <span className="truncate">{soc.label}</span>
                          {soc.verifiedViaOAuth && (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-emerald-200/65 truncate">
                          {soc.connected && (soc.handle || soc.url)
                            ? soc.handle || soc.url
                            : 'Not connected'}
                        </div>
                      </div>
                    </div>

                    {soc.connected && soc.url && !isEditing && (
                      <a
                        href={soc.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${soc.label} profile`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-[#0E3A5D] dark:hover:text-emerald-300"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="space-y-2 pt-1">
                      <input
                        value={socialHandle}
                        onChange={(e) => setSocialHandle(e.target.value)}
                        placeholder={meta.placeholderHandle}
                        className="w-full rounded-xl px-3 py-1.5 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                      />
                      <input
                        value={socialUrl}
                        onChange={(e) => setSocialUrl(e.target.value)}
                        placeholder={meta.placeholderUrl}
                        className="w-full rounded-xl px-3 py-1.5 text-xs bg-white dark:bg-[#051811] border border-slate-200 dark:border-emerald-400/25 text-slate-900 dark:text-emerald-50 focus:outline-none"
                      />
                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => setEditingSocialId(null)}
                          className="px-2.5 py-1 rounded-lg text-xs text-slate-500 hover:text-slate-800 dark:hover:text-emerald-100"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={savingSocial}
                          onClick={() => void handleSaveSocial(soc, true)}
                          className="px-3 py-1 rounded-lg text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 cursor-pointer"
                        >
                          Save & Connect
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      {soc.platform === 'github' && !gh?.connected ? (
                        <button
                          type="button"
                          onClick={() => void handleGitHubSignIn()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-90 cursor-pointer"
                        >
                          <Github className="w-3.5 h-3.5" />
                          <span>OAuth Login</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => beginEditSocial(soc)}
                          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                            soc.connected
                              ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20'
                              : 'bg-[#0E3A5D]/10 text-[#0E3A5D] dark:bg-emerald-500/15 dark:text-emerald-200 hover:bg-[#0E3A5D]/15'
                          }`}
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>{soc.connected ? 'Edit Link' : 'Connect'}</span>
                        </button>
                      )}

                      {soc.connected && (
                        <button
                          type="button"
                          onClick={() =>
                            soc.platform === 'github' && soc.verifiedViaOAuth
                              ? void handleGitHubSignOut()
                              : void handleSaveSocial(soc, false)
                          }
                          className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-600 dark:hover:text-rose-300 cursor-pointer"
                        >
                          <Unlink className="w-3.5 h-3.5" />
                          <span>Disconnect</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
