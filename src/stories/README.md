# Story File Conventions

## Naming
- Story files use the convention: `ComponentName.stories.tsx`
- Located in `src/stories/` for shared components
- Component-local stories may be co-located: `src/renderer/src/components/Foo/Foo.stories.tsx`

## Completeness Contract (from spec addendum §2.3)

Every component and page shipped must include Storybook stories covering **all three dimensions**:

| Dimension    | Required coverage |
|---|---|
| **States**   | default, hover, focus, active, disabled, loading, error (where applicable) |
| **Variants** | All prop combinations (size, intent, color, icon, etc.) |
| **Responsive** | Viewport stories at 375px, 768px, 1280px (compact), 1440px (standard), 1920px (wide) |

A component is **not done** until its Storybook stories cover all three dimensions.

## Usage

```tsx
import type { Meta, StoryObj } from '@storybook/react-vite'
import { MyComponent } from '@components/ui/my-component'

const meta: Meta<typeof MyComponent> = {
  title: 'UI/MyComponent',
  component: MyComponent,
  parameters: { layout: 'centered' },
  tags: ['autodocs']
}

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = { args: { ... } }
```

The app is dark only for now (see `docs/DESIGN.md`), so stories need no theme variant.

## Prototypes and old designs

- Prototypes live in `src/stories/prototypes/` with a story under "Prototypes". Build them from the
  real components and tokens, with made-up data.
- Add `tags: ['!manifest']` to any story that is not a real app component. Claude reads the component
  list from Storybook, and the tag keeps drawings and old explorations out of it.

## Claude and Storybook

With `pnpm storybook` running, Claude can read the component list and preview stories through the
connection in `.mcp.json`.
