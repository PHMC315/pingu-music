import { beforeEach, describe, expect, it } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from './App';
import { AppProviders } from './providers/AppProviders';
import { createFakeAudioPort, createFakeBackendBridge } from './lib/adapters/fakes';
import { useAppStore } from './store/useAppStore';

describe('App bootstrap', () => {
  beforeEach(() => {
    useAppStore.setState({ serverStatus: null, checkingServer: false });
  });

  it('renders Pingu Music and shows connected Server status from BackendBridge', async () => {
    const backend = createFakeBackendBridge({
      connected: true,
      url: 'https://music.example.local',
    });
    const audio = createFakeAudioPort({ positionSeconds: 65, durationSeconds: 238 });

    render(
      <AppProviders backend={backend} audio={audio}>
        <App />
      </AppProviders>,
    );

    expect(screen.getByRole('heading', { name: 'Pingu Music' })).toBeInTheDocument();
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('1:05 / 3:58')).toBeInTheDocument();
    expect(backend.pingCount()).toBe(1);
  });

  it('re-checks Server status when the user clicks Check Server', async () => {
    const backend = createFakeBackendBridge({
      connected: false,
      error: 'Server not configured',
    });
    const audio = createFakeAudioPort();

    render(
      <AppProviders backend={backend} audio={audio}>
        <App />
      </AppProviders>,
    );

    expect(await screen.findByText('Server not configured')).toBeInTheDocument();

    backend.setServerStatus({ connected: true, url: 'https://music.example.local' });
    fireEvent.click(screen.getByRole('button', { name: 'Check Server' }));

    await waitFor(() => {
      expect(screen.getByText('Connected')).toBeInTheDocument();
    });
    expect(backend.pingCount()).toBe(2);
  });

  it('updates AudioPort timer when snapshot emits a new position', async () => {
    const backend = createFakeBackendBridge({ connected: true });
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
