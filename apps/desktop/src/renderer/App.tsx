import { lazy, Suspense, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BidsSettings } from './components/BidsSettings';
import { AnatomyLayers, Inspector } from './components/Inspector';
import { LayoutLibrary } from './components/LayoutLibrary';
import { QuickTarget, QuickTargetController } from './components/QuickTarget';
import { TargetMapImportDialog } from './components/TargetMapImportDialog';
import { AutoDesignPanel, AutoDesignResults } from './components/AutoDesign';
import { usePlanningWorkspace } from './store/usePlanningWorkspace';
import { ViewportStore } from './store/viewportStore';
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

function PanelFrame({ title, side, collapsed = false, actions, children }: {
  title: string;
  actions?: ReactNode;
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
        {actions}
      </header>
      <div className="panel-body">{children}</div>
    </section>
  );
}

export function App() {
  const plan = usePlanningWorkspace();
  const [importing, setImporting] = useState(false);
  const settings = useProjectStore(state => state.project.projectionSettings);
  const busy = useProjectStore(state => state.projectOperation !== null);
  const quick = plan.target?.provenance.sourceKind === 'neurosynth-quick' ? plan.target : null;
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
        <PanelFrame title="Optode Design" side="left" collapsed={!leftVisible} actions={
            <div className="segmented design-mode" role="group" aria-label="Design mode">
              <button className={!plan.auto ? 'active' : ''} aria-pressed={!plan.auto}
                onClick={() => { if (plan.auto) { setImporting(false); plan.leave(); } }}>Manual</button>
              <button className={plan.auto ? 'active' : ''} aria-pressed={plan.auto} disabled={busy}
                onClick={() => { if (!plan.auto) plan.enter(); }}>Auto</button>
            </div>
        }>
          <div className="scroll-panel">
            {plan.auto ? <>
              <AutoDesignPanel functionalTargetName={plan.target?.target.label ?? null}
                regions={plan.regions} onRegionChange={plan.region}
                initialSettings={{ optodeRadiusMm: settings.optodeRadiusMm ?? 3.6, transmissionDepthMm: settings.defaultDepthMm ?? 25 }}
                running={plan.running} progress={plan.progress} onGenerate={(config) => {
                  setRightVisible(true);
                  void plan.generate(config);
                }} onCancel={plan.reset} onChange={plan.reset}
                targetPicker={<>
                  <QuickTarget compact selectedTarget={quick?.target ?? null} statistic={quick?.provenance.statistic}
                    onSelect={plan.quickTarget}
                    onClear={() => plan.functional(null)} />
                  <button className="plan-import" onClick={() => setImporting(true)}>Import NIfTI</button>
                </>} />
              {importing && <TargetMapImportDialog importMap={space => window.cortexlume.input.targetNifti(space)}
                onApply={plan.functional} onClose={() => setImporting(false)} onToast={plan.preview.getState().setToast} />}
              {plan.error && <div role="alert" className="control-block">{plan.error}</div>}
            </> : <>
              {plan.undo && <button className="plan-import" onClick={plan.undo}>Undo Auto Design</button>}
              <QuickTargetController />
              <Suspense fallback={<WorkspaceLoadingFallback label="2D EDITOR" />}><LayoutEditor /></Suspense>
              <BidsSettings />
              <LayoutLibrary />
            </>}
          </div>
        </PanelFrame>
        <PanelFrame title="3D Align">
          <ViewportStore.Provider value={plan.auto ? plan.preview : useProjectStore}>
            <Suspense fallback={<WorkspaceLoadingFallback label="3D VIEW" />}><HeadViewport preview={plan.auto} /></Suspense>
          </ViewportStore.Provider>
          <button className="boundary-toggle boundary-left" onClick={() => setLeftVisible((value) => !value)} title={leftVisible ? 'Collapse Optode Design' : 'Open Optode Design'}>{leftVisible ? '‹' : '›'}</button>
          <button className="boundary-toggle boundary-right" onClick={() => setRightVisible((value) => !value)} title={rightVisible ? 'Collapse Info Panel' : 'Open Info Panel'}>{rightVisible ? '›' : '‹'}</button>
        </PanelFrame>
        <PanelFrame title="Info Panel" side="right" collapsed={!rightVisible}>
          <div className="scroll-panel">
            {plan.auto ? <>
              {plan.result && <AutoDesignResults result={plan.result} selectedId={plan.selectedId}
                onSelect={plan.select} onApply={plan.apply} canReplace={plan.canReplace} onCancel={plan.leave} />}
              <AnatomyLayers store={plan.preview} />
            </> : <Inspector />}
          </div>
        </PanelFrame>
      </main>
    </div>
  );
}
