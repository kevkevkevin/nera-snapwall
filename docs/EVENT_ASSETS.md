# Top Chef event assets

The project owner supplied `1-Pasted-Image-1.jpg` (event backdrop) and `2-Pasted-Image-2.jpg` (logo on white). The built-in `image_gen` tool prepared two assets; the CLI/API fallback was not used. The existing original Nera wordmark remains in `public/nera-logo.png`.

The backdrop's baked-in corner wordmark and triangle were removed so responsive HTML can render branding without duplicates or cropped logos. The logo's white background was removed to true alpha. The logo is centered in the wall/camera headers, with its CSS width matched to the Nera wordmark at each breakpoint.

## Saved outputs

| Asset | Dimensions | Transfer size | Purpose |
| --- | --- | --- | --- |
| `public/event/top-chef-bg.webp` | 1280 × 720 | 34 KiB | Wall/camera background above 700 px |
| `public/event/top-chef-bg-mobile.webp` | 720 × 405 | 12 KiB | Smaller background at phone widths |
| `public/event/top-chef-logo.png` | 300 × 200, transparent | 21 KiB | Header logo, rendered 77–130 CSS px wide |

The phone background uses CSS cover positioning to adapt the landscape artwork to portrait displays. Original source attachments and full-resolution generated intermediates are not shipped to visitors.

To optimize prepared inputs again:

```powershell
node scripts/optimize-event-assets.mjs path/to/prepared-background.png path/to/transparent-logo.png
```

## Exact image-editing prompts

Logo (transparent background enabled):

> Use case: background-extraction. Edit target: the supplied NERA TOP CHEF logo. Remove only the plain white background to true transparency, including the white negative space between the utensils, flames, and letters. Keep the EXACT supplied logo, metallic detailing, colors, proportions, all lettering NERA TOP CHEF and composition unchanged. Preserve fine flame edges. Do not redraw, redesign, add glow, add shadows, or change the text. Keep a tight transparent margin around the whole intact logo. This is a transparent website logo asset, not a mockup.

Background (transparent background disabled):

> Use case: precise-object-edit. Edit target: the supplied 16:9 Nera cooking event background. Remove ONLY the small yellow Nera wordmark and tiny white lettering in the upper-left corner, and ONLY the small yellow triangle in the upper-right corner. Fill those two small areas with the existing dark grainy navy/red background texture. Keep every other part of the supplied artwork unchanged: the exact central mixing bowl, spoon, floating ingredients, flames/sparks, grain, colors, lighting, 16:9 composition, positioning, and framing. Do not invent any text, logos or additional objects. The corner branding will be rendered separately in responsive HTML.
