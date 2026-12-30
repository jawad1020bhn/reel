/* core.display.dock — Edition 05 mobile command-dock visibility, as a pure
   state machine. The dock hides on deliberate scroll-down in grids, returns on
   scroll-up or near the top, and never hides where shell says it must not
   (Watch chrome, open search, short landscape is still eligible — purity:
   eligibility is an input, not a DOM read). */
XR.define("core.display.dock", [], function (): DockModule {
  "use strict";
  const SHOW_AT_TOP = 24;      // px: always visible near the top
  const HIDE_AFTER = 140;      // px: only hide once the user is really reading
  const DELTA = 6;             // px of travel before intent is believed (hysteresis)

  interface DockState { hidden: boolean; lastY: number }
  function initial(): DockState { return { hidden: false, lastY: 0 }; }

  function next(state: DockState, scrollY: number, eligible: boolean): DockState {
    const y = Math.max(0, scrollY || 0);
    if (!eligible || y <= SHOW_AT_TOP) return { hidden: false, lastY: y };
    const dy = y - state.lastY;
    if (dy > DELTA && y > HIDE_AFTER) return { hidden: true, lastY: y };
    if (dy < -DELTA) return { hidden: false, lastY: y };
    return { hidden: state.hidden, lastY: y };
  }
  return { SHOW_AT_TOP, HIDE_AFTER, DELTA, initial, next };
});
