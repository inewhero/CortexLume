// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QuickTarget } from './QuickTarget';
import type { QuickTargetSummary } from '@cortexlume/contracts';

const target: QuickTargetSummary = {
  id: 'working-memory', label: 'Working memory', studyCount: 1091,
  aliases: [], domain: 'Memory & Learning', subdomain: 'Working Memory',
  laterality: 'bilateral', peakRegions: ['Middle frontal gyrus'],
  description: 'Positive FDR-corrected Neurosynth association z map.',
};

const setBridge = (science: Record<string, unknown>) => {
  Object.defineProperty(window, 'cortexlume', { configurable: true, value: { science } });
};

describe('QuickTarget', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('starts with discoverable targets and delegates selection by id', async () => {
    const onSelect = vi.fn().mockResolvedValue(undefined);
    setBridge({
      quickTargetSearch: vi.fn().mockResolvedValue([{ ...target, label: 'working memory', aliases: ['short term'] }]),
      quickTargetMap: vi.fn(),
    });
    render(<QuickTarget selectedTarget={null} onSelect={onSelect} onClear={vi.fn()} />);

    const toggle = screen.getByRole('button', { name: /Neurosynth/i });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).not.toHaveTextContent('UNTARGETED');
    expect(screen.getByRole('searchbox', { hidden: true }).closest('.quick-target-body')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(toggle);
    const result = await screen.findByRole('button', { name: /working memory/i });
    expect(result).toHaveTextContent('Working memory');
    expect(result).not.toHaveTextContent('short term');
    expect(screen.getByRole('button', { name: 'Search' })).toBeEnabled();
    fireEvent.click(result);
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith('working-memory'));
  });

  it('collapses after selection in Auto Design and omits manual placement guidance', async () => {
    setBridge({ quickTargetSearch: vi.fn().mockResolvedValue([target]), quickTargetMap: vi.fn() });
    const props = { compact: true, onSelect: vi.fn(), onClear: vi.fn() };
    const { rerender } = render(<QuickTarget {...props} selectedTarget={null} />);
    const toggle = screen.getByRole('button', { name: /Neurosynth/i });
    fireEvent.click(toggle);
    fireEvent.click(await screen.findByRole('button', { name: /working memory/i }));
    await waitFor(() => expect(toggle).toHaveAttribute('aria-expanded', 'false'));
    rerender(<QuickTarget {...props} selectedTarget={target} />);
    fireEvent.click(toggle);
    expect(screen.queryByText(/Place the patch/)).toBeNull();
    expect(screen.getByText('Working memory')).toBeVisible();
  });

  it('shows the study count beside the name without a subtitle', async () => {
    setBridge({
      quickTargetSearch: vi.fn().mockResolvedValue([target]),
      quickTargetMap: vi.fn(),
    });
    render(<QuickTarget selectedTarget={null} onSelect={vi.fn()} onClear={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Neurosynth/i }));
    expect(await screen.findByRole('button', { name: 'Working memory 1,091 studies' })).toBeInTheDocument();
    expect(screen.queryByText('Memory & Learning / Working Memory')).not.toBeInTheDocument();
  });

  it('summarizes the active target without representing the 2D grid as anatomy', () => {
    const onClear = vi.fn();
    setBridge({ quickTargetSearch: vi.fn(), quickTargetMap: vi.fn() });
    render(<QuickTarget selectedTarget={target} onSelect={vi.fn()} onClear={onClear} />);

    const toggle = screen.getByRole('button', { name: /Neurosynth/i });
    expect(toggle).not.toHaveTextContent('Working memory');
    fireEvent.click(toggle);
    expect(screen.getByText('Place the patch over the highlighted cortex in 3D.')).toBeInTheDocument();
    expect(screen.queryByText('Memory & Learning / Working Memory')).not.toBeInTheDocument();
    expect(screen.getByText('Middle frontal gyrus')).toBeInTheDocument();
    expect(document.querySelector('.target-heat-strip')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Neurosynth' })).toHaveAttribute('href', 'https://compose.neurosynth.org/');
    fireEvent.click(screen.getByRole('button', { name: /clear working memory target/i }));
    expect(onClear).toHaveBeenCalledOnce();
  });

  it('keeps the current target while opening the replacement search', async () => {
    setBridge({
      quickTargetSearch: vi.fn().mockResolvedValue([{ id: 'language', label: 'Language' }]),
      quickTargetMap: vi.fn(),
    });
    render(<QuickTarget selectedTarget={target} onSelect={vi.fn()} onClear={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Neurosynth/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Change target' }));

    expect(screen.getByText(/current layout will not change/i)).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /language/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Place the patch over the highlighted cortex in 3D.')).toBeInTheDocument();
  });

  it('retries the failed map selection rather than rerunning an unrelated search', async () => {
    const onSelect = vi.fn()
      .mockRejectedValueOnce(new Error('Map pack read failed.'))
      .mockResolvedValueOnce(undefined);
    setBridge({
      quickTargetSearch: vi.fn().mockResolvedValue([{ id: 'motor', label: 'Motor' }]),
      quickTargetMap: vi.fn(),
    });
    render(<QuickTarget selectedTarget={null} onSelect={onSelect} onClear={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Neurosynth/i }));
    fireEvent.click(await screen.findByRole('button', { name: /motor/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Map pack read failed.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledTimes(2));
    expect(onSelect).toHaveBeenLastCalledWith('motor');
  });
});
