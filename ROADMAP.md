# Pixeleaf roadmap

## Available in Developer Preview 02

Build the TypeScript packages locally and explore [Classic and four other UI presets](https://pixeleafjs.lemonadeframework.cz/examples/presets), the [Headless API](https://pixeleafjs.lemonadeframework.cz/getting-started/headless-api), mixed media, virtual galleries, autoplay and history. The [configurator](https://pixeleafjs.lemonadeframework.cz/configurator) generates integration code.

## In progress

- Refine the public contracts and documentation using feedback from developers.
- Expand regression coverage for gestures, keyboard interaction, focus and repeated gallery sessions.

## Planned

- Verify touch behavior on physical phones and complete a manual screen reader review.
- Review media, custom content and sharing for security and privacy.
- Document plugin development and prepare package distribution and release guidance.

## Future exploration

- **Custom gesture recognition** – Let developers define how Pixeleaf recognizes new gestures.
- **Gesture mapping** – Assign built-in or custom actions to gestures.
- **Gesture profiles** – Choose different gesture settings and actions for each UI preset.
- **Configurable gesture physics** – Adjust sensitivity, momentum and resistance at the edges.

Multi-resolution tiles, synchronized galleries, annotations and framework adapters are open questions. Feedback about concrete use cases will help prioritize them.

### Advanced touch gestures

- **Double tap and drag** – Zoom with one finger.
- **Pinch to dismiss** – Support configurable dismissal thresholds and custom actions.
- **Swipe up for information** – Reveal image details with a vertical swipe.
- **Long press** – Trigger contextual actions or previews.
- **Two-finger rotation** – Rotate content using two fingers.
- **Interactive dismiss** – Provide continuous visual feedback and reversible dismissal transitions.
- **Edge resistance** – Allow customization of elastic feedback at navigation boundaries.

### Gesture physics profiles

- **Default** – Preserve the standard Pixeleaf gesture behavior.
- **iOS-inspired** – Explore momentum, deceleration and elasticity inspired by iOS.
- **Android-inspired** – Explore motion and scrolling behavior inspired by Android.
- **Custom** – Define independent physics parameters for individual applications.
