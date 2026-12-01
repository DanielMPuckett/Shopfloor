# Story File Conventions

## Naming
- Story files use the convention: `ComponentName.stories.tsx`
- Located in `src/stories/` for shared components
- Component-local stories may be co-located: `src/renderer/src/components/Foo/Foo.stories.tsx`

## Completeness Contract (from spec addendum §2.3)

Every component and page shipped must include Storybook stories covering **all four dimensions**:

| Dimension    | Required coverage |
|---|---|
| **States**   | default, hover, focus, active, disabled, loading, error (where applicable) |
| **Variants** | All prop combinations (size, intent, color, icon, etc.) |
| **Responsive** | Viewport stories at 375px, 768px, 1280px (compact), 1440px (standard), 1920px (wide) |
| **Theme**    | Both light mode and dark mode for every story |

A component is **not done** until its Storybook stories pass all four dimensions.

## Usage

```tsx
import type { Meta, StoryObj } from '@storybook/react'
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
export const Dark: Story = {
  parameters: { themes: { themeOverride: 'dark' } },
  args: { ... }
}
```
