// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AutomaticPlanningResult, CortexLumeProject } from '@cortexlume/contracts';
import { AutoDesignPanel, AutoDesignResults } from './index';

afterEach(cleanup);

const props = () => ({
  functionalTargetName: 'Working memory', regions: ['Frontal Pole'], targetPicker: <div>Picker</div>,
  running: false, progress: null, onGenerate: vi.fn(), onChange: vi.fn(), onCancel: vi.fn(), onRegionChange: vi.fn(),
});
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const edit = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('Auto Design', () => {
  it('builds independent matrix and preset patches and limits the patch count', () => {
    const panel = props();
    render(<AutoDesignPanel {...panel} />);
    expect(screen.getByText('22')).toBeVisible();
    fireEvent.click(button('Duplicate'));
    fireEvent.click(screen.getByLabelText('Reverse source / detector'));
    edit('Short channels', '2');
    edit('Pitch (mm)', '28');
    expect(screen.getByText('46')).toBeVisible();
    fireEvent.click(button('Add'));
    edit('Patch type', '1s4d-cross-30mm');
    fireEvent.click(button('Duplicate'));
    expect(button('Add')).toBeDisabled();
    expect(button('Duplicate')).toBeDisabled();
    fireEvent.click(button('Delete'));
    fireEvent.click(button('Generate'));
    expect(panel.onGenerate).toHaveBeenCalledWith(expect.objectContaining({
      target: null, patches: [
        expect.objectContaining({ pitchMm: 30, reverseSourceDetector: false, shortChannelCount: 0 }),
        expect.objectContaining({ pitchMm: 28, reverseSourceDetector: true, shortChannelCount: 2 }),
        { presetId: '1s4d-cross-30mm' },
      ],
    }));
    expect(panel.onChange).toHaveBeenCalled();
  });

  it('requires a target and rejects invalid hardware and channel limits', () => {
    const panel = props();
    render(<AutoDesignPanel {...panel} functionalTargetName={null} initialSettings={{ optodeRadiusMm: 4, transmissionDepthMm: 20 }} />);
    expect(button('Generate')).toBeDisabled();
    fireEvent.click(button('Harvard–Oxford'));
    expect(screen.queryByText('Picker')).toBeNull();
    expect(button('Generate')).toBeDisabled();
    edit('Harvard–Oxford region', 'Frontal Pole');
    expect(panel.onRegionChange).toHaveBeenCalledWith('Frontal Pole');
    edit('Short channels', '9');
    expect(button('Generate')).toBeDisabled();
    edit('Short channels', '8');
    edit('Rows', '12');
    edit('Columns', '12');
    expect(button('Generate')).toBeDisabled();
    edit('Columns', '2');
    fireEvent.click(screen.getByText('Advanced constraints'));
    edit('Long min (mm)', '41');
    expect(button('Generate')).toBeDisabled();
    edit('Long min (mm)', '26');
    fireEvent.click(button('Generate'));
    expect(panel.onGenerate).toHaveBeenCalledWith(expect.objectContaining({
      target: { kind: 'harvard-oxford-region', label: 'Frontal Pole' }, longChannelRangeMm: [26, 40],
      optodeRadiusMm: 4, transmissionDepthMm: 20,
    }));
  });

  it('locks input during generation and supports cancellation', () => {
    const panel = props();
    render(<AutoDesignPanel {...panel} running progress={0.4} />);
    expect(button('Add')).toBeDisabled();
    expect(screen.getByRole('progressbar')).toHaveAttribute('value', '0.4');
    fireEvent.click(button('Cancel'));
    expect(panel.onCancel).toHaveBeenCalledOnce();
  });

  it('previews candidates, shows guidance and prevents applying rejected placements', () => {
    const candidates = ['a', 'b', 'c'].map((stableId, i) => ({
      stableId, rank: i + 1, accepted: i < 2, rejectionReasons: i < 2 ? [] : ['projection_failed'],
      metrics: { nominalTargetMassCoverage: 0.789, minimumOptodeClearanceMm: 12 + i, meanSpacingDistortionMm: 1 },
    }));
    const result: AutomaticPlanningResult = {
      recommendedCandidateId: 'a',
      projects: candidates.map(({ stableId }) => ({ planning: {
        candidates, selectedCandidateId: stableId, guidance: { recommendedPatchCount: 2, significantTargetComponentCount: 2, flags: [] },
    } } as unknown as CortexLumeProject)),
    };
    const actions = { result, onApply: vi.fn(), onSelect: vi.fn(), onCancel: vi.fn() };
    const { rerender } = render(<AutoDesignResults {...actions} selectedId="c" />);
    expect(button('Apply')).toBeDisabled();
    expect(screen.getByText('Recommended patches')).toBeVisible();
    expect(screen.getByText('Projection failed')).toBeVisible();
    expect(screen.getAllByText('78.9%')).toHaveLength(3);
    edit('Sort by', 'clearance');
    expect(screen.getAllByRole('button')[0]).toHaveTextContent('Candidate 2');
    fireEvent.click(button(/Candidate 1.*Recommended/));
    expect(actions.onSelect).toHaveBeenCalledWith('a');
    rerender(<AutoDesignResults {...actions} selectedId="a" />);
    fireEvent.click(button('Apply'));
    expect(actions.onApply).toHaveBeenCalledOnce();
    fireEvent.click(button('Cancel'));
    expect(actions.onCancel).toHaveBeenCalledOnce();
  });
});
