import {
  Eye,
  EyeOff,
  LoaderCircle,
  PlugZap,
  Plus,
  Save,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { toast } from 'sonner';
import type { ServerStatus } from '../lib/ports';
import { cn } from '../lib/utils';
import { useBackendBridge } from '../providers/usePorts';
import { Button } from './ui/button';

export interface ServerSetupFormProps {
  initialUrl?: string;
  initialFallbackUrls?: string[];
  initialUsername?: string;
  isEditing: boolean;
  onSaved: (status: ServerStatus) => void;
  onCleared: (status: ServerStatus) => void;
  onCancel?: () => void;
}

type FeedbackState =
  | { kind: 'idle' }
  | { kind: 'success'; message: string }
  | { kind: 'error'; message: string };

export function ServerSetupForm({
  initialUrl = '',
  initialFallbackUrls = [],
  initialUsername = '',
  isEditing,
  onSaved,
  onCleared,
  onCancel,
}: ServerSetupFormProps) {
  const backend = useBackendBridge();
  const [url, setUrl] = useState(initialUrl);
  const [fallbackUrls, setFallbackUrls] = useState<string[]>(initialFallbackUrls);
  const [username, setUsername] = useState(initialUsername);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busyAction, setBusyAction] = useState<'test' | 'save' | 'clear' | null>(null);
  const [feedback, setFeedback] = useState<FeedbackState>({ kind: 'idle' });

  const clearFeedback = () => {
    setFeedback((prev) => (prev.kind === 'idle' ? prev : { kind: 'idle' }));
  };

  const cleanFallbackUrls = () =>
    fallbackUrls.map((item) => item.trim()).filter((item) => item.length > 0);

  const validateFields = (): string | null => {
    const trimmedUrl = url.trim();
    if (!trimmedUrl) {
      return 'Server URL is required';
    }
    if (!/^https?:\/\//i.test(trimmedUrl)) {
      return 'Server URL must start with http:// or https://';
    }
    for (let i = 0; i < fallbackUrls.length; i += 1) {
      const candidate = fallbackUrls[i].trim();
      if (candidate && !/^https?:\/\//i.test(candidate)) {
        return `Fallback URL ${i + 1} must start with http:// or https://`;
      }
    }
    if (!username.trim()) {
      return 'Username is required';
    }
    if (!isEditing && !password) {
      return 'Password is required';
    }
    return null;
  };

  const handleTest = async () => {
    const validationError = validateFields();
    if (validationError) {
      setFeedback({ kind: 'error', message: validationError });
      return;
    }

    const cleanedFallbacks = cleanFallbackUrls();
    setBusyAction('test');
    setFeedback({ kind: 'idle' });
    try {
      const result = await backend.testServerConnection({
        url: url.trim(),
        ...(cleanedFallbacks.length > 0 ? { fallbackUrls: cleanedFallbacks } : {}),
        username: username.trim(),
        password,
      });
      if (result.connected) {
        setFeedback({
          kind: 'success',
          message:
            cleanedFallbacks.length > 0 && result.url
              ? `Connected via ${result.url}`
              : 'Connection succeeded',
        });
      } else {
        setFeedback({
          kind: 'error',
          message: result.error ?? 'Could not reach Server',
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to reach Server',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSave = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validationError = validateFields();
    if (validationError) {
      setFeedback({ kind: 'error', message: validationError });
      return;
    }

    const cleanedFallbacks = cleanFallbackUrls();
    setBusyAction('save');
    setFeedback({ kind: 'idle' });
    try {
      const result = await backend.saveServerConfig({
        url: url.trim(),
        ...(cleanedFallbacks.length > 0 ? { fallbackUrls: cleanedFallbacks } : {}),
        username: username.trim(),
        password,
      });
      if (result.connected && result.configured) {
        setPassword('');
        toast.success('Connected to Server');
        onSaved(result);
      } else {
        const message = result.error ?? 'Could not save Server configuration';
        setFeedback({ kind: 'error', message });
        toast.error(message);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Could not save Server configuration';
      setFeedback({ kind: 'error', message });
      toast.error(message);
    } finally {
      setBusyAction(null);
    }
  };

  const handleClear = async () => {
    setBusyAction('clear');
    setFeedback({ kind: 'idle' });
    try {
      const status = await backend.clearServerConfig();
      setUrl('');
      setFallbackUrls([]);
      setUsername('');
      setPassword('');
      toast.success('Server credentials removed');
      onCleared(status);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Failed to clear Server credentials';
      setFeedback({ kind: 'error', message });
      toast.error(message);
    } finally {
      setBusyAction(null);
    }
  };

  const isBusy = busyAction !== null;

  return (
    <form onSubmit={(event) => void handleSave(event)} noValidate className="space-y-5">
      <div className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="server-url"
            className="block text-[13px] font-medium text-primary"
          >
            Server URL
          </label>
          <input
            id="server-url"
            name="url"
            type="url"
            autoComplete="url"
            spellCheck={false}
            placeholder="https://music.example.com"
            value={url}
            disabled={isBusy}
            onChange={(event) => {
              setUrl(event.target.value);
              clearFeedback();
            }}
            className="min-h-12 w-full rounded-lg border border-subtle bg-elevated px-3.5 text-sm text-primary placeholder:text-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50"
          />
          <p className="text-xs text-secondary">
            Supports HTTPS, Tailscale, or local network Navidrome addresses.
          </p>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13px] font-medium text-primary">
              Fallback URLs (optional)
            </span>
            <button
              type="button"
              disabled={isBusy}
              onClick={() => {
                setFallbackUrls((prev) => [...prev, '']);
                clearFeedback();
              }}
              className="inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-lg px-2 text-xs font-medium text-accent transition-transform duration-[120ms] ease-out hover:bg-accent-soft active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" strokeWidth={1.75} aria-hidden="true" />
              Add fallback URL
            </button>
          </div>
          {fallbackUrls.map((value, index) => (
            <div key={index} className="flex items-center gap-2">
              <input
                type="url"
                aria-label={`Fallback URL ${index + 1}`}
                autoComplete="url"
                spellCheck={false}
                placeholder="https://tailscale-or-remote.example.com"
                value={value}
                disabled={isBusy}
                onChange={(event) => {
                  const next = event.target.value;
                  setFallbackUrls((prev) =>
                    prev.map((item, idx) => (idx === index ? next : item)),
                  );
                  clearFeedback();
                }}
                className="min-h-12 min-w-0 flex-1 rounded-lg border border-subtle bg-elevated px-3.5 text-sm text-primary placeholder:text-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50"
              />
              <button
                type="button"
                aria-label={`Remove fallback URL ${index + 1}`}
                disabled={isBusy}
                onClick={() => {
                  setFallbackUrls((prev) =>
                    prev.filter((_, idx) => idx !== index),
                  );
                  clearFeedback();
                }}
                className="inline-flex min-h-12 min-w-12 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-subtle bg-elevated text-secondary transition-colors hover:bg-hover hover:text-status-error focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-50"
              >
                <X className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          ))}
          <p className="text-xs text-secondary">
            Checked in order on startup — local/home first, then fallbacks.
          </p>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="server-username"
            className="block text-[13px] font-medium text-primary"
          >
            Username
          </label>
          <input
            id="server-username"
            name="username"
            type="text"
            autoComplete="username"
            spellCheck={false}
            placeholder="Enter your username"
            value={username}
            disabled={isBusy}
            onChange={(event) => {
              setUsername(event.target.value);
              clearFeedback();
            }}
            className="min-h-12 w-full rounded-lg border border-subtle bg-elevated px-3.5 text-sm text-primary placeholder:text-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="server-password"
            className="block text-[13px] font-medium text-primary"
          >
            Password
          </label>
          <div className="relative">
            <input
              id="server-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder={isEditing ? 'Leave blank to keep saved password' : 'Enter your password'}
              value={password}
              disabled={isBusy}
              onChange={(event) => {
                setPassword(event.target.value);
                clearFeedback();
              }}
              className="min-h-12 w-full rounded-lg border border-subtle bg-elevated py-2 pr-12 pl-3.5 text-sm text-primary placeholder:text-muted focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-50"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 flex w-12 cursor-pointer items-center justify-center rounded-r-lg text-secondary transition-colors hover:text-primary focus-visible:outline-2 focus-visible:outline-accent"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              ) : (
                <Eye className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>
      </div>

      <p className="flex items-center gap-2 text-xs text-secondary">
        <ShieldCheck
          className="h-4 w-4 shrink-0 text-status-connected"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        Credentials are verified via salt + MD5 and stored in your OS keychain.
      </p>

      {feedback.kind !== 'idle' && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={cn(
            'flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm',
            feedback.kind === 'error'
              ? 'border-status-error/30 bg-status-error/10 text-primary'
              : 'border-status-connected/30 bg-status-connected/10 text-primary',
          )}
        >
          <span
            className={cn(
              'h-2 w-2 shrink-0 rounded-full',
              feedback.kind === 'error' ? 'bg-status-error' : 'bg-status-connected',
            )}
            aria-hidden="true"
          />
          <span>{feedback.message}</span>
        </div>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {isEditing && onCancel && (
            <Button
              type="button"
              variant="ghost"
              disabled={isBusy}
              onClick={onCancel}
              className="min-h-12 sm:min-h-10"
            >
              Cancel
            </Button>
          )}
          {isEditing && (
            <Button
              type="button"
              variant="ghost"
              disabled={isBusy}
              onClick={() => void handleClear()}
              className="min-h-12 text-status-error hover:bg-status-error/10 hover:text-status-error sm:min-h-10"
            >
              <Trash2 className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
              Disconnect
            </Button>
          )}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <Button
            type="button"
            variant="surface"
            disabled={isBusy}
            onClick={() => void handleTest()}
            className="min-h-12 sm:min-h-10"
          >
            {busyAction === 'test' ? (
              <LoaderCircle
                className="h-4 w-4 animate-spin"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            ) : (
              <PlugZap className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            {busyAction === 'test' ? 'Testing…' : 'Test connection'}
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={isBusy}
            className="min-h-12 sm:min-h-10"
          >
            {busyAction === 'save' ? (
              <LoaderCircle
                className="h-4 w-4 animate-spin"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            ) : (
              <Save className="h-4 w-4" strokeWidth={1.75} aria-hidden="true" />
            )}
            {busyAction === 'save' ? 'Connecting…' : 'Save & Connect'}
          </Button>
        </div>
      </div>
    </form>
  );
}
