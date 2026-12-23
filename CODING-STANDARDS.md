# Pixeleaf coding standards

Until the first stable API, contributors MUST improve a flawed public contract directly when the change is in scope. Explain the technical reason and update consumers, fixtures, declarations, reference and examples together. Do not keep aliases, fallback implementations or migration wrappers solely for earlier development snapshots.

These standards apply to fixes, features, plugins, presets, tests and tooling. MUST denotes a requirement, SHOULD a recommendation with room for a reasoned alternative and MAY an option. Review the diff against these rules before submitting a pull request.

## Package boundaries

Use the public entries declared in package manifests. The import policy in `scripts/workspace-imports.mjs` lists the permitted runtime and type-only dependencies. Keep core independent of concrete views. Page View owns track position, Zoom View owns media geometry and presets own presentation. A shared module must never select a specific preset. Each preset must be independently usable. Keep CSS imports explicit.

## Packages, files and names

- A change MUST fit the responsibility of its package and module. Ask which component would need to change if the presentation, policy or resource lifetime changed independently. A new module SHOULD isolate one such decision. Keep private helpers local until there is a second concrete use or an independent test boundary.
- Use the existing public `src/index.ts` and import rules. New entries SHOULD list exports explicitly. An entry MAY contain a small factory. Move substantial listener registration or state management into a named implementation when it would obscure the public surface. Review every added name behind an existing wildcard.
- Use PascalCase for types, camelCase for values and verbs for actions. Group pure external and workspace imports before relative imports, keep side-effect order intentional, then group contracts, constants, the main implementation and local helpers by reading order. Place a short helper before its first use when it clarifies the main operation. Avoid sections that merely repeat a declaration name.
- Use `Options` for consumer construction inputs, `Settings` for shared preset settings, `Context` for a single call's supplied capabilities, `State` for an observable snapshot and `Events` for the event map. A controller coordinates a lifetime or commands. Avoid using Controller or Manager for a bag of helpers. Preserve established public names.
- Names MUST distinguish identities, positions and units when they can be confused. Prefer `linkPosition`, `photoIndex`, `slideId`, `deadlineMs` and `durationMs` over `i`, `key` and `time` across callbacks. Local x, y and dt are useful in a short formula. Name non-obvious thresholds near the policy they control. Keep unrelated thresholds independent even if their values coincide.

## Classes, construction and function composition

Before adding a branch, **identify the existing method's responsibility**. A change MUST preserve it. Evaluate a named method or module for a new decision, separate lifetime, repeated rule or callback with independent failure handling. Choose the simplest option that lets a reader trace the normal path and all exits. Keep a single expression inline when its purpose is obvious.

A constructor SHOULD read as validation, creation of parts, connection of owners and first synchronization. Existing constructors that start work MUST retain their public timing. Do not introduce a mandatory second initialization call just to shorten them. Assign readonly fields during construction. A helper MAY return a small group of related elements. Register rollback for each acquisition before starting the next fallible step, including an immediate subscription.

Avoid growing a positional signature like the following internal session call.

```ts
createSession(root, layout, settings, items, index, true, undefined, visit, previews);
```

Prefer a named internal input when optional positions, booleans or interchangeable types obscure intent. A discriminant SHOULD express mutually exclusive inputs. This example assumes a local SessionBase containing root, layout, settings, items and index.

```ts
type SessionInput = SessionBase & (
  | { kind: "inline"; launch: PresetSession["launch"] }
  | { kind: "modal"; visit: Visit | undefined; previews: PresetSession["previews"] }
);

createSession({ root, layout, settings, items, index, kind: "modal", visit, previews });
```

Here undefined is legal for the two explicitly typed values. Omit an absent optional key where its declared type requires omission. Keep a short mathematical call or ordered DOM append positional when that communicates the operation better. Review signature changes against the preview policy above.

Use guards for terminal conditions. Replace nested choices with named decisions when the reader must keep several modes in mind. Prefer a local function that receives a specific input over one that depends on many mutable captures. Avoid one-method classes, speculative extension points, generic utility collections and helpers that simply rename a call.

**Review prompts.** Review functions over 50 lines, constructors over 40, files over 400, more than four positional parameters or arguments, nesting beyond three levels and cyclomatic complexity above ten. Inspect callback depth independently. These values prompt a discussion of what would become easier to understand, test, extend or release. A small change that adds another unrelated duty still needs review below those values. A cohesive state transition MAY remain long when splitting would hide ownership checks. Record the reasoning for a significant increase. A numeric threshold alone never requires a split.

## Type safety and the public surface

Keep strict mode enabled and use type-only imports for types. For new public API the following requirements strengthen the default guidance for inferred returns and comments.

1. New public functions, methods and getters MUST have explicit return types. Exported factories and callable values MUST expose a deliberate signature. Use named contracts for complex results that consumers need to understand or implement. Keep internal-only parameters and helper return shapes out of new public declarations.
2. Use interfaces for object contracts and type aliases for unions, mapped types and callbacks where appropriate. Model an exclusive choice using a discriminated union. Keep a set of independent blockers such as autoplay suspension reasons composable. Preserve useful relationships such as `K extends keyof Events` and `Events[K]`. Avoid generic parameters that carry no relationship.
3. New observation APIs MUST keep writes with the owner. Use readonly collections for borrowed inputs and readonly views for observable data. Remember that `readonly state: Store<T>` still permits state.set. Existing writable APIs require compatibility review before narrowing. Applications should request movement through `gallery.goTo(index)`.
4. At an untrusted boundary, narrow unknown before reading it. Avoid `any`, non-null assertions and casts that substitute for validation. Record every exception in review. A validated event-map lookup and an unchecked type assertion from external input have different evidence requirements.
5. Check the actual emitted declaration and inferred call site. Verify the public import from a consumer without source path aliases. Keep the API inventory and examples aligned with the runtime. Never silently export an internal type to work around an awkward declaration.

## TSDoc and internal comments

All source documentation MUST be in English. New public classes, functions, methods, constructors with explicit contracts, interfaces, aliases, options, event payloads and other new public members MUST have useful TSDoc at their declaration. Put meaning next to the symbol the caller will hover. A re-export MAY rely on its target's TSDoc. Avoid padding a comment with the symbol's name. Changes to an existing contract MUST update its documentation.

For each contract cover applicable defaults, units, range, meaning of omission, runtime mutability, constraints, ownership and cleanup. Explain type parameters and non-obvious arguments, return values, cancellation, synchronous exceptions, promise rejection and when success becomes observable. For events include ordering, repetition, veto and the state visible to listeners. Use `@typeParam`, `@param`, `@returns`, `@throws`, `@remarks` and `@deprecated` where they add useful structure. Check the text in declarations and the generated reference. An external catalog cannot supply IDE hover text.

Avoid a description like `/** Slide interval. */`. A useful option description is specific.

```ts
/** Base slide duration in milliseconds. Defaults to 5000. Must be finite and positive. */
interval?: number;
```

For a command, distinguish acceptance from completion. This excerpt applies to PageView.

```ts
/**
 * Request a zero-based slide position. A later request can interrupt this one.
 * @returns Whether the request was accepted. Observe `change` for settlement.
 */
goTo(index: number, options?: { transition?: PageTransition }): boolean;
```

Internal comments SHOULD explain why an invariant, ordering constraint or unusual guard matters. For example, a subscriber can synchronously destroy a view even when control-flow narrowing suggests it is still live. Skip comments that merely describe assignments or loops.

## State, errors and resource ownership

Observe promise failures and check the identity of an operation both before and after awaiting it.

- Each new mutable fact MUST have an owner, an update point and an invalidation point. Name the difference between requested, mounted and settled state. Keep derived button state out of the engine. A subscription may deliver immediately or reenter the owner before it returns.
- A resource MUST have one deterministic release path. Use ResourceScope for resources sharing a lifetime. Register an emitter disposer with scope.add and DOM listeners with scope.listen where appropriate. Distinguish an instance, a replaceable session, a slide and a single async request. Use a separate AbortController or scope for shorter work. Restore borrowed DOM even when setup throws. The failure path must work before the caller receives an instance.
- Invalidate and detach the old owner before calling external cleanup. Check ownership **again on return**, even for synchronous cleanup. A boolean destroyed check cannot distinguish two still-live replacements. Preserve the first failure, report further errors with context and let independent cleanup finish. Respect the documented listener semantics.
- Return or await public async work. Handle detached rejections at their starting point with operation context. Treat cancellation as expected only when the operation has actually lost ownership or the platform specifies cancellation. Guard successful and failed continuations, including fallback DOM updates. Release stale resources even if the producer ignored abort.

An unsafe pattern is `await write(); button.title = "Copied";` when a slide can be replaced during the write. Prefer a guard tied to the exact row and request. The caller supplies the identity check and owns invalidation.

```ts
async function copySource(
  write: () => Promise<void>,
  isCurrent: () => boolean,
  button: HTMLButtonElement,
  showFallback: () => void,
): Promise<void> {
  try {
    await write();
  } catch {
    if (isCurrent()) showFallback();
    return;
  }
  if (!isCurrent()) return;
  button.title = "Copied";
  button.setAttribute("aria-label", "Copied");
}
```

For work returning an owned View, the stale branch must also release that View. Use `finally` with an identity comparison before removing a pending record. Avoid deleting a replacement request that reused the same slide ID.

## DOM and events

- Work from explicit references, semantic state and documented hooks. Never identify an action by localized text or the ordinal position of a child. For example, avoid `row.textContent === "Source"`. Supply `{ label: "Source", value: sourceLink(item.src, ui) }` to InformationPanel.update and leave consumer metadata as text.
- Bind once per owner, account for capture, cancellation and repeated mounting, and remove listeners deterministically. Keep controls and their listeners together when a compact layout moves them. A selector MAY identify a semantic state such as aria-current. A measurement that selects a layout mode SHOULD document its zero-size behavior.
- Preserve keyboard navigation, native focus, accessible labels and reduced motion preferences. Check defaultPrevented, composition, modifiers, interactive descendants and nested scrolling where applicable. A control's action, accessible name, disabled state and focus return MUST agree after an update.

## Adding plugins and presets

**Plugins.** Choose the narrowest host interface the plugin needs. Describe the capability and installation lifetime. Keep per-installation state in setup or explicitly document a single-use instance. Bind rollback to the installation signal before calling a fallible renderer. Returning a disposer at the end alone cannot handle a throw before return. Exercise duplicate installation, partial failure, removal during notification and independent hosts. A compatibility marker does not establish a pattern for new features.

**Presets.** Start a new photo layout with createPreset and a named build operation. Use composeReader only when its controls fit. Keep layout and variant decisions local. Pass concrete element references, use session.scope and read the appropriate state signal. Separate creation of the layout from repeated updates such as rendering an article for a new ID. Keep feature conditions visible to the bundler. Avoid selecting a concrete design in shared code. Test shared modes, empty data, replacement, failed initialization and teardown. Check that disabled features can be eliminated from a production consumer.

## Performance, tests and review

Use performance evidence and the testing workflow. Protect bounded work, gesture sampling, frame allocation, coordinate continuity and the single track writer. A new per-frame traversal, layout read or allocation MUST have a reason and appropriate evidence. Preserve checks immediately after consumer callbacks. Prefer a deterministic bound on rendered nodes, requests or updates over a machine-specific time threshold. Keep large input fixtures and a realistic interrupted-motion scenario.

Every implementation change MUST include appropriate tests. For fixes start with a focused reproduction. For refactoring preserve existing assertions and add characterization coverage for the affected behavior and failure paths. Public type changes need positive and negative consumer examples. Examples and scripts need tests appropriate to their consumers. For documentation-only changes verify links, examples and scope. Run the [contribution checks](CONTRIBUTING.md#changes-and-pull-requests).

Before completion, review the actual diff against this document. State the owner, what can reenter or fail, the public impact, any added complexity, the test evidence and remaining uncertainty. A passing check cannot decide whether a boundary is clear.

Contributors MUST follow the [contract review workflow](CONTRIBUTING.md#changes-and-pull-requests) when changing public declarations, exports or dependencies. Keep source and emitted TSDoc complete. The quality debt list MUST remain empty. Treat metric changes as review prompts and explain significant growth. A line-specific lint directive MUST name the rule and give a reason after `--`.

**Exceptions.** Record each justified exception in the change review with the rule, exact location, reason, alternatives considered, evidence and condition for revisiting it. Keep enduring local invariants beside the relevant code. An exception to a MUST requires explicit project approval. Never weaken a check, silently expand a baseline, discard assertions or add an unjustified lint suppression. Follow the existing narrow directive rules for approved exceptions.
