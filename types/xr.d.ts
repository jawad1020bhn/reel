/* The XR module system's type surface, translated from src/kernel/kernel.js.

   Every translated module is a call to XR.define(name, deps, factory). The factory's
   parameters are typed here, per module, in types/modules.d.ts — so a module that asks
   for a service it is not allowed to have, or that calls a method a service does not
   expose, is a compile error instead of a runtime "is not a function" (which this
   codebase has already shipped twice: activity.creatorSignalOf, activity.dwellStats). */

/* The optional-first form `XR.define(name, factory)` also exists: a module with no
   dependencies (core.util, infra.platform) declares itself that way. */
declare function define(name: string, deps: readonly string[] | XRFactory, factory?: XRFactory): void;
declare function bind(abstractName: string, concreteName: string): void;

interface XRSystem {
  define: typeof define;
  bind: typeof bind;
  resolve(name: string): any;
  resolveAll(prefix: string): any[];
  has(name: string): boolean;
  names(prefix?: string): string[];
  _reset(): void;
  version: string;
}

declare var XR: XRSystem;

interface Window {
  XR: XRSystem;
  XREELS_MANIFEST?: { scripts: string[]; styles: string[]; vendor?: string[]; version?: string; lazyFeatures?: Array<{ id: string; title?: string; icon?: string; route?: string; nav?: boolean; order?: number; scripts?: string[]; styles?: string[] }> };
  XREELS_SITE?: SiteConfig;
  Hls?: { isSupported?(): boolean };
  /** The shared deletion ledger shipped with a deployment (data/deleted.js). */
  XREELS_DELETED_IDS?: string[];
  XREELS_READY?: boolean;
  XREELS_LOAD_ERRORS?: Array<{ file: string; message: string; line?: number }>;
}

/* Extra browser APIs this app relies on that lib.dom does not declare. */
interface Navigator {
  /** Network Information API (Chromium): lets the loader avoid high bitrates on save-data. */
  connection?: { saveData?: boolean; effectiveType?: string };
  /** iOS Safari: true when running from the home screen. */
  standalone?: boolean;
}

/* --- the kernel (src/kernel/kernel.ts) ----------------------------------------- */

interface ModuleDefinition {
  deps: string[];
  factory: (...args: any[]) => unknown;
  layer: string;
}

type XRFactory = (...args: any[]) => unknown;

/** The kernel module's own view of the object it installs on the global. */
type XRGlobal = XRSystem;
