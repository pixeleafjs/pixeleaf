import type { Plugin, SlideId } from "@pixeleafjs/core";
import type { PageView } from "@pixeleafjs/page-view";

/** Keep stable IDs in a URL. Use a unique parameter per gallery. */
export interface HistoryPluginOptions {
  /** Write the query or fragment. Defaults to hash. */
  strategy?: "hash" | "query";
  /** Name of the gallery parameter. Defaults to slide. */
  parameter?: string;
  /** A superseded lookup is aborted. Active failures are logged and leave the selection unchanged. */
  getIndexById?: (
    id: string,
    signal: AbortSignal,
  ) => number | undefined | Promise<number | undefined>;
  /** Push the first history entry. Defaults to false. */
  pushInitialEntry?: boolean;
  /** Replace instead of pushing each selection. Defaults to true. */
  replaceOnChange?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
function currentState(): Record<string, unknown> {
  const value: unknown = history.state;
  return isRecord(value) ? value : {};
}
function owners(state: Record<string, unknown>) {
  return isRecord(state.pixeleafHistory) ? state.pixeleafHistory : {};
}
// A remount may resume a previous session, but never claim a live instance's token.
const liveOwners = new Set<string>();

function newOwner(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function")
    return crypto.randomUUID();
  return `history-${Math.random().toString(36).slice(2)}`;
}

function entryOwner(parameter: string): string | undefined {
  const owner = owners(currentState())[parameter];
  return typeof owner === "string" ? owner : undefined;
}

function parameters(url: URL, strategy: "query" | "hash"): URLSearchParams {
  return strategy === "query" ? url.searchParams : new URLSearchParams(url.hash.slice(1));
}

/** Restores the selected slide from the URL until a newer accepted navigation takes precedence. */
export class HistoryPlugin {
  /** Create a plugin for the host’s plugins list. */
  static create(options: HistoryPluginOptions = {}): Plugin<PageView> {
    return {
      name: "history",
      apiVersion: "1.0",
      capabilities: ["deep-link", "browser-history"],
      setup: ({ host, signal }) => {
        if (typeof window === "undefined") return;
        const strategy = options.strategy ?? "hash";
        const parameter = options.parameter ?? "slide";
        const initialIndex = host.currIndex;
        const existing = entryOwner(parameter);
        const owner = existing && !liveOwners.has(existing) ? existing : newOwner();
        liveOwners.add(owner);

        let pendingWrite: { index: number; id?: SlideId } | undefined;
        let restoringTarget: number | undefined;
        let lookup: AbortController | undefined;
        let wroteEntry = false;
        let lastURL = location.href;

        const write = (id: SlideId): void => {
          const url = new URL(location.href);
          const params = parameters(url, strategy);
          if (params.get(parameter) === String(id)) return;
          params.set(parameter, String(id));
          if (strategy === "hash") url.hash = params.toString();
          const previous = currentState();
          const state = {
            ...previous,
            pixeleafHistory: { ...owners(previous), [parameter]: owner },
          };
          const push =
            options.replaceOnChange === false || (!wroteEntry && options.pushInitialEntry);
          history[push ? "pushState" : "replaceState"](state, "", url);
          lastURL = url.href;
          wroteEntry = true;
        };

        const cancelLookup = (): void => {
          const previous = lookup;
          lookup = undefined;
          previous?.abort(new DOMException("History navigation superseded", "AbortError"));
        };

        const restore = async (): Promise<void> => {
          pendingWrite = undefined;
          lastURL = location.href;
          const previous = lookup;
          const controller = new AbortController();
          lookup = controller;
          const isCurrent = (): boolean => lookup === controller && !signal.aborted;
          previous?.abort(new DOMException("History navigation superseded", "AbortError"));
          try {
            const token = entryOwner(parameter);
            if (!isCurrent() || !options.getIndexById) return;
            if (token !== undefined && token !== owner) return;
            const value = parameters(new URL(lastURL), strategy).get(parameter);
            const index =
              value === null ? initialIndex : await options.getIndexById(value, controller.signal);
            if (!isCurrent() || index === undefined) return;
            if (!Number.isInteger(index) || index < 0 || index >= host.slideCount) return;
            if (host.currIndex === index) return;

            // Limit the origin marker to the synchronous request, never the async transition.
            restoringTarget = index;
            try {
              host.goTo(index, { transition: "instant" });
            } finally {
              restoringTarget = undefined;
            }
          } catch (error) {
            if (isCurrent()) throw error;
          } finally {
            if (lookup === controller) lookup = undefined;
          }
        };

        const apply = (): void => {
          restore().catch((error: unknown) => {
            console.error("History restoration failed", error);
          });
        };

        const subscriptions: (() => void)[] = [];
        const release = () => {
          liveOwners.delete(owner);
          cancelLookup();
          for (const unsubscribe of subscriptions.splice(0)) unsubscribe();
        };
        signal.addEventListener("abort", release, { once: true });
        subscriptions.push(
          host.on("navigationstart", ({ to }) => {
            if (restoringTarget === to) return;
            pendingWrite = { index: to };
            cancelLookup();
          }),
        );
        // navigationstart precedes the index commit. Bind the write to its first
        // committed ID so a later edit can move it without transferring ownership.
        subscriptions.push(
          host.index.subscribe((index) => {
            const pending = pendingWrite;
            if (!pending || pending.index !== index || pending.id !== undefined) return;
            const { currentId } = host.diagnostics;
            if (currentId !== undefined) pending.id = currentId;
          }),
        );
        subscriptions.push(
          host.on("change", ({ index, id }) => {
            if (!pendingWrite || signal.aborted) return;
            if (
              pendingWrite.id !== undefined ? pendingWrite.id !== id : pendingWrite.index !== index
            )
              return;
            pendingWrite = undefined;
            try {
              write(id);
            } catch (error) {
              console.error("History update failed", error);
            }
          }),
        );
        subscriptions.push(
          host.on("collectionchange", () => {
            if (
              pendingWrite &&
              (pendingWrite.id === undefined || pendingWrite.id !== host.diagnostics.currentId)
            )
              pendingWrite = undefined;
            cancelLookup();
          }),
        );

        window.addEventListener("popstate", apply, { signal });
        if (strategy === "hash") {
          window.addEventListener(
            "hashchange",
            () => {
              if (location.href !== lastURL) apply();
            },
            { signal },
          );
        }
        apply();
      },
    };
  }
}
