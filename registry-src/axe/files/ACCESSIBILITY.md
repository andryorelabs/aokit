# Accessibility

The target is WCAG 2.2, levels A and AA.

## Automated checks

`expectAccessible(page)` from `e2e/accessibility.ts` runs axe with the WCAG 2.0, 2.1 and 2.2 A and AA rules plus best practice. Any violation fails the test, whatever its impact. Call it on each page and on each state that changes the page, such as an open dialog or a form with errors.

Automated checks find only part of the problems. A passing run does not show that a page is accessible.

## Exemptions

Exempt a rule only when it cannot be fixed, and say why:

```ts
await expectAccessible(page, {
  exemptions: [{ rule: "color-contrast", reason: "The text is part of the brand logo." }],
});
```

## Manual checks

Do these for each new screen or component:

- Keyboard: reach and use every control with the keyboard only, with no trap.
- Focus: the focus indicator is visible, follows a logical order, is not covered, and returns after a dialog closes.
- Screen reader: names, roles, states, headings and landmarks make sense, and updates are announced.
- Text alternatives: images and icons that carry meaning are described, and decorative ones are ignored.
- Zoom: at 200% and 400%, content reflows without loss or two-way scrolling.
- Contrast and color: text over images and hover or focus states stay readable, and color is not the only cue.
- Forms: each field has a visible label, and errors say what is wrong and how to fix it.
- Pointer: targets are large enough, and dragging has a single-click alternative.
- Reduced motion: animation stops or shrinks when the system asks for reduced motion.
- Media: video has captions, and audio has a transcript.
