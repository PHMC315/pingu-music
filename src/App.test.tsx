import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from './App';
import { AppProviders } from './providers/AppProviders';
import { createFakeAudioPort, createFakeBackendBridge } from './lib/adapters/fakes';
import { useAppStore } from './store/useAppStore';

describe('Server setup and connection status', () => {
  beforeEach(() => {
    useAppStore.setState({
      serverStatus: null,
      checkingServer: false,
      editingServer: false,
    });
  });

  it('auto-reconnects on startup and shows green Connected indicator', async () => {
    const backend = createFakeBackendBridge({
      connected: true,
      configured: true,
      url: 'https://music.example.local',
      username: 'alice',
    });
    const audio = createFakeAudioPort({ positionSeconds: 65, durationSeconds: 238 });

    render(
      <AppProviders backend={backend} audio={audio}>
        <App />
      </AppProviders>,
    );

    expect(screen.getByRole('heading', { name: 'Pingu Music' })).toBeInTheDocument();
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('https://music.example.local')).toBeInTheDocument();
    expect(screen.getByText('alice')).toBeInTheDocument();
    expect(screen.getByText('1:05 / 3:58')).toBeInTheDocument();
    expect(backend.getCallCounts().getStatus).toBe(1);
    expect(screen.getByTestId('server-status-dot')).toHaveClass('bg-status-connected');
  });

  it('shows setup screen when unconfigured, surfaces test error, and saves on success', async () => {
    const backend = createFakeBackendBridge({
      connected: false,
      configured: false,
      error: 'Server not configured',
    });
    backend.setTestResponse({
      connected: false,
      configured: false,
      error: 'Invalid username or password',
    });

    render(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    const urlInput = await screen.findByLabelText('Server URL');
    const usernameInput = screen.getByLabelText('Username');
    const passwordInput = screen.getByLabelText('Password');

    fireEvent.change(urlInput, { target: { value: 'https://music.example.com' } });
    fireEvent.change(usernameInput, { target: { value: 'alice' } });
    fireEvent.change(passwordInput, { target: { value: 'wrong-pass' } });

    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid username or password');
    expect(backend.getCallCounts().testConnection).toBe(1);
    expect(backend.getCallCounts().saveConfig).toBe(0);

    fireEvent.change(passwordInput, { target: { value: 'correct-pass' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();

    backend.setTestResponse(null);
    fireEvent.click(screen.getByRole('button', { name: 'Test connection' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Connection succeeded');

    fireEvent.click(screen.getByRole('button', { name: 'Save & Connect' }));

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('https://music.example.com')).toBeInTheDocument();
    expect(screen.getByTestId('server-status-dot')).toHaveClass('bg-status-connected');
    expect(backend.getCallCounts().saveConfig).toBe(1);
    expect(backend.getLastCredentials()).toEqual({
      url: 'https://music.example.com',
      username: 'alice',
      password: 'correct-pass',
    });
  });

  it('validates empty fields locally before calling backend', async () => {
    const backend = createFakeBackendBridge({
      connected: false,
      configured: false,
      error: 'Server not configured',
    });

    render(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    const submitButton = await screen.findByRole('button', { name: 'Save & Connect' });
    fireEvent.click(submitButton);

    expect(await screen.findByRole('alert')).toHaveTextContent('Server URL is required');
    expect(backend.getCallCounts().saveConfig).toBe(0);
  });

  it('shows error state with Retry and Edit credentials when saved Server is unreachable', async () => {
    const backend = createFakeBackendBridge({
      connected: false,
      configured: true,
      url: 'https://music.example.local',
      username: 'alice',
      error: 'Could not reach Server',
    });

    render(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Could not reach Server')).toBeInTheDocument();
    expect(screen.getByTestId('server-status-dot')).toHaveClass('bg-status-error');

    backend.setServerStatus({
      connected: true,
      configured: true,
      url: 'https://music.example.local',
      username: 'alice',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Check Server' }));

    await waitFor(() => {
      expect(screen.getByText('Connected')).toBeInTheDocument();
    });
    expect(backend.getCallCounts().getStatus).toBe(2);

    fireEvent.click(screen.getByRole('button', { name: 'Edit credentials' }));
    expect(screen.getByLabelText('Server URL')).toHaveValue('https://music.example.local');
    expect(screen.getByLabelText('Username')).toHaveValue('alice');
    expect(screen.getByLabelText('Password')).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Connected')).toBeInTheDocument();
  });

  it('clears saved credentials when disconnecting from Edit view', async () => {
    const backend = createFakeBackendBridge({
      connected: true,
      configured: true,
      url: 'https://music.example.local',
      username: 'alice',
    });

    render(
      <AppProviders backend={backend} audio={createFakeAudioPort()}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit credentials' }));
    fireEvent.click(screen.getByRole('button', { name: 'Disconnect' }));

    expect(await screen.findByLabelText('Server URL')).toHaveValue('');
    expect(backend.getCallCounts().clearConfig).toBe(1);
  });

  it('updates AudioPort timer when snapshot emits a new position', async () => {
    const backend = createFakeBackendBridge({
      connected: true,
      configured: true,
      url: 'https://music.example.local',
      username: 'alice',
    });
    const audio = createFakeAudioPort({ positionSeconds: 0, durationSeconds: 180 });

    render(
      <AppProviders backend={backend} audio={audio}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('0:00 / 3:00')).toBeInTheDocument();
    act(() => {
      audio.emit({ positionSeconds: 122 });
    });

    expect(screen.getByText('2:02 / 3:00')).toBeInTheDocument();
  });
});
