-- WealthOS Schema Parity Migration
-- Adds missing budget_limit_minor column to user_categories used by PlansPage & useData.tsx
ALTER TABLE public.user_categories
  ADD COLUMN IF NOT EXISTS budget_limit_minor bigint;
