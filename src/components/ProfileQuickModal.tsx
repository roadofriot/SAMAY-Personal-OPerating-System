import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Gamepad2,
  HardDrive,
  Loader2,
  LogOut,
  Settings,
  UserCircle2,
  X,
} from 'lucide-react';
import type { NavSection, SamayState } from '../../shared/types';
import { samayApi } from '../lib/api';
import {
  signInWithGoogleAccount,
  signOutGoogleDrive,
  useGoogleAccount,
} from '../lib/googleDrive';

interface ProfileQuickModalProps {
  open: boolean;
  onClose: () => void;
  state: SamayState;
  onStateChange: (next: SamayState) => void;
  onNavigate: (section: NavSection) => void;
  onToggleStealth: () => void;
}

export function ProfileQuickModal({
  open,
  onClose,
  state,
  onStateChange,
  onNavigate,
  onToggleStealth,
}: ProfileQuickModalProps) {
  const profile = state.settings.userProfile;
  const google = useGoogleAccount();

  const [name, setName] = useState(profile.name);
  const [handle, setHandle] = useState(profile.handle);
  const [email, setEmail] = useState(profile.email);
  const [role, setRole] = useState(profile.role);
  const [bio, setBio] = useState(profile.bio);
  const [avatarUrl, setAvatarUrl] = useState(profile.avatarUrl);
  const [saving, setSaving] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(profile.name);
    setHandle(profile.handle);
    setEmail(profile.email);
    setRole(profile.role);
    setBio(profile.bio);
    setAvatarUrl(profile.avatarUrl);
    setNotice(null);
  }, [open, profile]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const displayAvatar =
    avatarUrl ||
    google.user?.photoURL ||
    '/src/assets/images/avatar_samay_user_1795820807727.jpg';

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      setNotice({ kind: 'err', text: 'Profile image must be under 2 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => {
      setAvatarUrl(String(reader.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    try {
      const { state: next } = await samayApi.updateProfile({
        name: name.trim() || profile.name,
        handle: handle.trim() || profile.handle,
        email: email.trim() || profile.email,
        role: role.trim() || profile.role,
        bio: bio.trim(),
        avatarUrl,
      });
      onStateChange(next);
      setNotice({ kind: 'ok', text: 'Profile updated.' });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Unable to save profile.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    setNotice(null);
    try {
      const { user } = await signInWithGoogleAccount();
      const nextName = user.displayName || name;
      const nextEmail = user.email || email;
      const nextAvatar = user.photoURL || avatarUrl;
      setName(nextName);
      setEmail(nextEmail);
      setAvatarUrl(nextAvatar);
      const { state: next } = await samayApi.updateProfile({
        name: nextName,
        email: nextEmail,
        avatarUrl: nextAvatar,
      });
      onStateChange(next);
      setNotice({ kind: 'ok', text: `Signed in with Google (${nextEmail}).` });
    } catch (err) {
      setNotice({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Google sign-in was cancelled.',
      });
    } finally {
      setGoogleLoading(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutGoogleDrive();
    setNotice({ kind: 'ok', text: 'Signed out of Google account.' });
  };

  const connectedSocials = (state.socials ?? []).filter((s) => s.connected).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Profile & Account"
      className="fixed inset-0 z-50 flex items-center justify-center samay-safe-modal bg-slate-950/50 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg max-h-[88dvh] flex flex-col samay-glass rounded-2xl border border-slate-200/80 dark:border-emerald-400/20 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/70 dark:border-emerald-400/15 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <img
                src={displayAvatar}
                alt={name}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-full object-cover border border-slate-200 dark:border-emerald-400/30"
              />
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Change profile photo"
                className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#0E3A5D] dark:bg-emerald-500 text-white dark:text-emerald-950 flex items-center justify-center shadow cursor-pointer"
              >
                <Camera className="w-2.5 h-2.5" />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleAvatarUpload}
                className="hidden"
              />
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-bold text-slate-900 dark:text-emerald-50 truncate">
                {name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-emerald-200/70 truncate">
                {email || handle}
                {connectedSocials > 0 ? ` · ${connectedSocials} connected` : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile screen"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-900/5 dark:text-emerald-200 dark:hover:bg-emerald-400/10 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Google Account Connection */}
          <div className="space-y-2.5 pb-4 border-b border-slate-200/70 dark:border-emerald-400/15">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900 dark:text-emerald-50">
                  Google Account
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-emerald-200/70">
                  {google.user
                    ? `Signed in as ${google.user.email}${google.hasDriveToken ? ' · Drive active' : ''}`
                    : 'Direct Google login to sync your name, email, and profile photo.'}
                </p>
              </div>
              {google.user ? (
                <button
                  type="button"
                  onClick={() => void handleGoogleSignOut()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-emerald-400/20 text-rose-600 dark:text-rose-300 hover:bg-rose-500/10 cursor-pointer shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign out</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={googleLoading}
                  onClick={() => void handleGoogleSignIn()}
                  className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-lg bg-white text-[#1f1f1f] border border-[#747775] hover:bg-[#f8f9fa] text-xs font-medium shadow-xs cursor-pointer disabled:opacity-60 shrink-0"
                >
                  {googleLoading ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#4285F4]" />
                  ) : (
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      viewBox="0 0 48 48"
                      className="w-3.5 h-3.5 block shrink-0"
                      aria-hidden="true"
                    >
                      <path
                        fill="#EA4335"
                        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                      />
                      <path
                        fill="#4285F4"
                        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                      />
                      <path
                        fill="#34A853"
                        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                      />
                      <path fill="none" d="M0 0h48v48H0z" />
                    </svg>
                  )}
                  <span>Sign in with Google</span>
                </button>
              )}
            </div>
          </div>

          {notice && (
            <div
              className={`rounded-lg px-3 py-2 text-xs font-medium ${
                notice.kind === 'ok'
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
              }`}
            >
              {notice.text}
            </div>
          )}

          {/* Inline Profile Details Form */}
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-emerald-200/75">
                  Full Name
                </label>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white/80 dark:bg-[#051811] px-3 py-2 text-xs text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-sky-500/30 dark:focus:ring-emerald-400/30"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-emerald-200/75">
                  Handle
                </label>
                <input
                  value={handle}
                  onChange={(e) => setHandle(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white/80 dark:bg-[#051811] px-3 py-2 text-xs text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-sky-500/30 dark:focus:ring-emerald-400/30"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-emerald-200/75">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white/80 dark:bg-[#051811] px-3 py-2 text-xs text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-sky-500/30 dark:focus:ring-emerald-400/30"
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[11px] font-medium text-slate-600 dark:text-emerald-200/75">
                  Role / Title
                </label>
                <input
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white/80 dark:bg-[#051811] px-3 py-2 text-xs text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-sky-500/30 dark:focus:ring-emerald-400/30"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="block text-[11px] font-medium text-slate-600 dark:text-emerald-200/75">
                Short Bio
              </label>
              <textarea
                rows={2}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full rounded-lg border border-slate-200 dark:border-emerald-400/20 bg-white/80 dark:bg-[#051811] px-3 py-2 text-xs text-slate-900 dark:text-emerald-50 focus:outline-none focus:ring-2 focus:ring-sky-500/30 dark:focus:ring-emerald-400/30"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#0E3A5D] text-white dark:bg-emerald-500 dark:text-emerald-950 hover:opacity-95 disabled:opacity-50 cursor-pointer"
              >
                {saving ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>{saving ? 'Saving...' : 'Save Profile'}</span>
              </button>
            </div>
          </form>

          {/* Clean Quick Actions */}
          <div className="pt-3 border-t border-slate-200/70 dark:border-emerald-400/15 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate('profile');
              }}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200/80 dark:border-emerald-400/15 text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer"
            >
              <UserCircle2 className="w-3.5 h-3.5 text-slate-500 dark:text-emerald-300" />
              <span>Full Profile &amp; Socials</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate('settings');
              }}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200/80 dark:border-emerald-400/15 text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5 text-slate-500 dark:text-emerald-300" />
              <span>Settings &amp; AI Modes</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onNavigate('files');
              }}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200/80 dark:border-emerald-400/15 text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer"
            >
              <HardDrive className="w-3.5 h-3.5 text-slate-500 dark:text-emerald-300" />
              <span>Files &amp; Google Drive</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onToggleStealth();
              }}
              className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200/80 dark:border-emerald-400/15 text-slate-700 dark:text-emerald-100 hover:bg-slate-900/5 dark:hover:bg-emerald-400/10 cursor-pointer"
            >
              <Gamepad2 className="w-3.5 h-3.5 text-slate-500 dark:text-emerald-300" />
              <span>Stealth Game Mode</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
