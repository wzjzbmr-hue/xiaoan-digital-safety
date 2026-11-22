// Browser history changes presentation only; it never rebinds a voice session.
export function installPreviewNavigation({ getState, restore }) {
  const history = window.history;
  let pendingPop = false;
  const routeView = () => location.hash.startsWith('#/dashboard') ? 'dashboard' : location.hash.startsWith('#/voice') ? 'voice' : 'workspace';
  function snapshot() {
    const state = getState();
    return { xiaoanUiDesign: true, currentId: state.currentId, view: state.view, overlay: state.overlay };
  }
  function route(value) {
    const detail = value.overlay ? '/' + value.overlay.type : '';
    return '#/' + value.view + detail;
  }
  function sync() {
    if (pendingPop) return;
    const next = snapshot(), previous = history.state;
    if (previous?.xiaoanUiDesign && previous.currentId !== next.currentId) {
      history.replaceState(next, '', route(next)); return;
    }
    if (previous?.xiaoanUiDesign && previous.overlay && previous.view === next.view && (!next.overlay || previous.overlay.returnTo === next.overlay.type)) {
      pendingPop = true; history.back(); return;
    }
    if (JSON.stringify(previous) !== JSON.stringify(next)) history.pushState(next, '', route(next));
  }
  window.addEventListener('popstate', event => {
    pendingPop = false;
    const saved = event.state?.xiaoanUiDesign ? event.state : { view: routeView(), overlay: null };
    restore({ view: saved.view, overlay: saved.currentId === getState().currentId ? saved.overlay : null });
    history.replaceState(snapshot(), '', route(snapshot()));
  });
  restore({ view: routeView(), overlay: null, initial: true });
  history.replaceState(snapshot(), '', route(snapshot()));
  return { sync, replace() { history.replaceState(snapshot(), '', route(snapshot())); } };
}
