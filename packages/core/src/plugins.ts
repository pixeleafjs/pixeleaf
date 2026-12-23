import { ResourceScope } from "./resources.js";

/** Version of the plugin contract understood by the host. */
export const PLUGIN_API_VERSION = "1.0";

/**
 * Host instance, API version and signal for the lifetime of a plugin.
 * @typeParam Host - Owner available during setup.
 */
export interface PluginContext<Host> {
  /** Controller passed to each plugin during setup. */
  host: Host;
  /** Abort signal for the current lifetime. */
  signal: AbortSignal;
  /** Plugin API version. */
  apiVersion: string;
}

/**
 * Install a named extension in a compatible host.
 * @typeParam Host - Controller type required by this installation.
 */
export interface Plugin<Host = unknown> {
  /** Unique registration name. */
  readonly name: string;
  /** Declare the supported plugin API. */
  readonly apiVersion?: string;
  /** List features advertised to the host. */
  readonly capabilities?: readonly string[];
  /** Attach to the host and optionally return teardown logic. */
  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- Setup can register cleanup on the signal without returning a disposer.
  setup(context: PluginContext<Host>): void | (() => void);
}

/**
 * Owns plugin installations. Synchronous setup failures dispose the installation before
 * propagating.
 * @typeParam Host - Controller supplied to plugin setup.
 */
export class PluginHost<Host> {
  readonly #installations = new Map<string, ResourceScope>();
  #destroyed = false;
  readonly #plugins = new Map<string, Plugin<Host>>();

  /** Associate installations with a host whose lifetime the caller controls. */
  constructor(
    /** Controller passed to each plugin during setup. */
    readonly host: Host,
  ) {}
  /** Names of installed plugins. */
  get names(): string[] {
    return [...this.#plugins.keys()];
  }
  /** Check for a capability advertised by an installed plugin. */
  hasCapability(capability: string): boolean {
    return [...this.#plugins.values()].some((plugin) => plugin.capabilities?.includes(capability));
  }

  /**
   * Reserve a unique name, run setup synchronously and publish only on success. Setup errors
   * abort this installation.
   */
  use(plugin: Plugin<Host>): void {
    if (this.#destroyed) throw new Error("Cannot install plugins after destroy");
    if (this.#installations.has(plugin.name))
      throw new Error(`Plugin already installed: ${plugin.name}`);
    const major = plugin.apiVersion?.split(".")[0];
    if (major && major !== PLUGIN_API_VERSION.split(".")[0]) {
      throw new Error(`Plugin ${plugin.name} requires incompatible API ${plugin.apiVersion}`);
    }
    const { name } = plugin;
    const scope = new ResourceScope();
    // Reserve the name before invoking user code, but publish only after setup.
    this.#installations.set(name, scope);
    try {
      const teardown = plugin.setup({
        host: this.host,
        signal: scope.signal,
        apiVersion: PLUGIN_API_VERSION,
      });
      if (teardown) scope.add(teardown);
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- A setup callback can destroy its host.
      if (!this.#destroyed) this.#plugins.set(name, plugin);
    } catch (error) {
      scope.dispose();
      this.#installations.delete(name);
      throw error;
    }
  }

  /** Abort installations in reverse order and forget all plugin capabilities. */
  destroy(): void {
    if (this.#destroyed) return;
    this.#destroyed = true;
    this.#plugins.clear();
    for (const scope of [...this.#installations.values()].reverse()) scope.dispose();
    this.#installations.clear();
  }
}
