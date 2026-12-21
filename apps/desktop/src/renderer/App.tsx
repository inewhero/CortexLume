import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BidsSettings } from './components/BidsSettings';
import { Inspector } from './components/Inspector';
import { LayoutLibrary } from './components/LayoutLibrary';
import { TargetPicker } from './components/TargetPicker';
import { cancelPlacement, usePlacement } from './store/targetPlacement';
import { TopBar } from './components/TopBar';
import type { UpdateCheckResult } from '../shared/startup';
import { useProjectStore } from './store/projectStore';
import { confirmProjectTransition } from './lib/unsavedChanges';

const HeadViewport = lazy(async () => {
  const module = await import('./components/HeadViewport');
  return { default: module.HeadViewport };
});

const LayoutEditor = lazy(async () => {
  const module = await import('./components/LayoutEditor');
  return { default: module.LayoutEditor };
});

function WorkspaceLoadingFallback({ label }: { label: string }) {
  return <div className="workspace-loading" role="status">LOADING {label}…</div>;
}

function PlacementStatus() {
  const { job, stage } = usePlacement();
  if (!job) return null;
  return <div className="placement-status" role="status">
    <span>{stage === 'search' ? 'Finding placement…' : stage === 'coverage' ? 'Comparing placements…' : 'Placing patch…'}</span>
    <button onClick={cancelPlacement}>Cancel</button>
  </div>;
}

function PanelFrame({ title, side, collapsed = false, children }: {
  title: string;
  side?: 'left' | 'right';
  collapsed?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={`workspace-panel panel-${side ?? 'center'} ${collapsed ? 'is-collapsed' : 'is-open'}`}
      aria-hidden={collapsed || undefined}
    >
      <header className="panel-chrome">
        <strong className="panel-title">{title}</strong>
        {!side && <PlacementStatus />}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function App() {
  const placing = usePlacement(state => !!state.job);
  const manualTarget = useProjectStore(state => state.functionalTarget);
  const setManualTarget = useProjectStore(state => state.setFunctionalTarget);
  const busy = useProjectStore(state => state.projectOperation !== null);
  const loadProject = useProjectStore((state) => state.loadProject);
  const setProjectPath = useProjectStore((state) => state.setProjectPath);
  const setToast = useProjectStore((state) => state.setToast);
  const [leftVisible, setLeftVisible] = useState(true);
  const [rightVisible, setRightVisible] = useState(true);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const columns = useMemo(() => [
    leftVisible ? 'clamp(360px, 28vw, 440px)' : '0px',
    'minmax(460px, 1fr)',
    rightVisible ? 'clamp(300px, 22vw, 350px)' : '0px',
  ].join(' '), [leftVisible, rightVisible]);

  useEffect(() => {
    let active = true;
    void window.cortexlume?.project.startup().then((opened) => {
      if (!active || !opened) return;
      loadProject(opened.project);
      setProjectPath(opened.path);
      setToast(`Loaded ${opened.project.name}.`);
    }).catch((error) => {
      if (active) setToast(`Open error: ${error instanceof Error ? error.message : String(error)}`);
    });
    return () => { active = false; };
  }, [loadProject, setProjectPath, setToast]);

  useEffect(() => {
    let active = true;
    let checking = false;
    const check = () => {
      const startup = window.cortexlume?.startup;
      if (!startup || !navigator.onLine || checking) return;
      checking = true;
      void startup.checkUpdate()
        .then((update) => {
          if (active) setAvailableUpdate(update.status === 'available' ? update : null);
        })
        .catch(() => {
          // Offline and unavailable update sources remain completely silent.
        })
        .finally(() => { checking = false; });
    };
    check();
    window.addEventListener('online', check);
    return () => {
      active = false;
      window.removeEventListener('online', check);
    };
  }, []);

  useEffect(() => window.cortexlume.window.onCloseRequested(() => {
    void confirmProjectTransition()
      .then((allow) => window.cortexlume.window.finishClose(allow))
      .catch((error) => {
        setToast(`Close error: ${error instanceof Error ? error.message : String(error)}`);
        return window.cortexlume.window.finishClose(false);
      });
  }), [setToast]);

  return (
    <div className="app-shell">
      <TopBar
        update={availableUpdate}
        onOpenUpdate={() => void confirmProjectTransition().then((confirmed) => {
          if (confirmed) return window.cortexlume?.startup.openRelease();
          return undefined;
        }).catch((error) => {
          setToast(`Update error: ${error instanceof Error ? error.message : String(error)}`);
        })}
      />
      <main className="workspace" style={{ gridTemplateColumns: columns }}>
        <PanelFrame title="Optode Design" side="left" collapsed={!leftVisible}>
          <div className="scroll-panel">
            <TargetPicker target={manualTarget} onChange={setManualTarget} disabled={busy || placing} onToast={setToast} />
            <Suspense fallback={<WorkspaceLoadingFallback label="2D EDITOR" />}><LayoutEditor /></Suspense>
            <LayoutLibrary />
            <BidsSettings />
          </div>
        </PanelFrame>
        <PanelFrame title="3D Align">
          <Suspense fallback={<WorkspaceLoadingFallback label="3D VIEW" />}><HeadViewport /></Suspense>
          <button className="boundary-toggle boundary-left" onClick={() => setLeftVisible((value) => !value)} title={leftVisible ? 'Collapse Optode Design' : 'Open Optode Design'}>{leftVisible ? '‹' : '›'}</button>
          <button className="boundary-toggle boundary-right" onClick={() => setRightVisible((value) => !value)} title={rightVisible ? 'Collapse Info Panel' : 'Open Info Panel'}>{rightVisible ? '›' : '‹'}</button>
        </PanelFrame>
        <PanelFrame title="Info Panel" side="right" collapsed={!rightVisible}>
          <div className="scroll-panel"><Inspector /></div>
        </PanelFrame>
      </main>
    </div>
  );
}
