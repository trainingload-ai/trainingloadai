-- Persist configurable two-column home workbench layout
ALTER TYPE "enum_setting_category" ADD VALUE IF NOT EXISTS 'HOME_WORKBENCH_LAYOUT';
