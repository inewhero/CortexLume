import { useState } from 'react';
import type { AutomaticPlanningResult, PlanningCandidateSummary } from '@cortexlume/contracts';
import './AutoDesign.css';

interface ResultsProps {
  result: AutomaticPlanningResult;
  selectedId: string | null;
  onSelect(id: string): void;
  onApply(replace: boolean): void;
  canReplace?: boolean;
  onCancel(): void;
}

const percentage = (value: number | undefined) => value == null ? '—' : `${(value * 100).toFixed(1)}%`;
const reasonLabels: Record<string, string> = {
  optode_outside_cranial_support: 'Optode outside cranial support',
  projection_failed: 'Projection failed',
  channel_distance_out_of_range: 'Channel length outside range',
  cross_patch_optode_overlap: 'Overlapping patch optodes',
  distributed_target_more_patches_recommended: 'Distributed target',
};
const reasonLabel = (code: string) => reasonLabels[code] ?? code.replaceAll('_', ' ');

function priority(candidate: PlanningCandidateSummary, order: string) {
  switch (order) {
    case 'coverage': return candidate.metrics.nominalTargetMassCoverage;
    case 'robust': return candidate.metrics.robustP10TargetMassCoverage;
    case 'clearance': return candidate.metrics.minimumOptodeClearanceMm;
    default: return -candidate.rank;
  }
}

export function AutoDesignResults({ result, selectedId, onSelect, onApply, onCancel, canReplace }: ResultsProps) {
  const [replace, setReplace] = useState(false);
  const [order, setOrder] = useState('rank');
  const record = result.projects[0]?.planning;
  if (!record) return null;
  const { guidance } = record;
  const selected = record.candidates.find(item => item.stableId === selectedId);
  const applicable = selected?.accepted && result.projects.some(project => project.planning?.selectedCandidateId === selectedId);
  return <section className="auto-design" aria-label="Design candidates">
    <h3>Candidates</h3>
    {guidance && <div className="ad-summary">
      <div className="ad-row">Recommended patches <code>{guidance.recommendedPatchCount}</code></div>
      <div className="ad-row">Target components <code>{guidance.significantTargetComponentCount}</code></div>
      {guidance.flags.map(flag => <div key={flag}>{reasonLabel(flag)}</div>)}
    </div>}
    <label className="ad-row">Sort by
      <select value={order} onChange={event => setOrder(event.target.value)}>
        <option value="rank">Planner rank</option>
        <option value="coverage">Target coverage</option>
        <option value="robust">Robust P10</option>
        <option value="clearance">Min. clearance</option>
      </select>
    </label>
    {[...record.candidates].sort((a, b) => Number(b.accepted) - Number(a.accepted)
      || priority(b, order) - priority(a, order)).map(({ stableId, rank, accepted, rejectionReasons, metrics }) =>
      <button key={stableId} className="ad-card" type="button" aria-pressed={stableId === selectedId}
        onClick={() => onSelect(stableId)}>
        <span className="ad-row"><strong>Candidate {rank}</strong>
          {!accepted ? <span className="ad-warning">Rejected</span>
            : stableId === result.recommendedCandidateId && <b>Recommended</b>}</span>
        <span className="ad-metrics">
          <span>Target coverage</span><code>{percentage(metrics.nominalTargetMassCoverage)}</code>
          <span>Robust P10</span><code>{percentage(metrics.robustP10TargetMassCoverage)}</code>
          <span>Worst case</span><code>{percentage(metrics.robustWorstTargetMassCoverage)}</code>
          <span>Specificity</span><code>{percentage(metrics.targetSupportSpecificity)}</code>
          <span>Atlas alignment</span><code>{percentage(metrics.anatomicalTargetAlignment)}</code>
          <span>Min. clearance</span><code>{metrics.minimumOptodeClearanceMm.toFixed(1)} mm</code>
          <span>Spacing distortion</span><code>{metrics.meanSpacingDistortionMm.toFixed(1)} mm</code>
        </span>
        {rejectionReasons.map(reason => <span className="ad-warning" key={reason}>{reasonLabel(reason)}</span>)}
      </button>)}
    <div className="ad-actions ad-apply">
      <select aria-label="Apply to" value={replace && canReplace ? 'replace' : 'new'}
        onChange={event => setReplace(event.target.value === 'replace')}>
        <option value="new">New project</option>
        {canReplace && <option value="replace">Replace layout</option>}
      </select>
      <button className="primary" type="button" disabled={!applicable} onClick={() => onApply(Boolean(canReplace && replace))}>Apply</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </div>
  </section>;
}
