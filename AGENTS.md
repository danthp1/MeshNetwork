# MeshNetwork conventions

- Global workspace and preference state lives in Zustand with `redux()` and
  `devtools()` middleware. Keep DevTools enabled; never put passwords or session
  tokens into state/actions. Reducer/async-command helpers may use Redux Toolkit;
  do not introduce a second Redux store or React-Redux provider.
- Persist account preferences in Supabase `user_preferences`, guarded by RLS.
  Browser/Zustand state is a preview/cache, not the persistence layer.
- Use shadcn/ui primitives and Lucide. Keep the interface minimal and support
  both light and dark appearance through semantic color tokens.
- Preserve the user's static square scenario markers. Animated glyph artwork
  belongs only on login/registration and must support pause/reduced motion.
- Keep migrations immutable; append new migrations. Test RLS and real local
  authentication before releasing through the main GitOps pipeline.
