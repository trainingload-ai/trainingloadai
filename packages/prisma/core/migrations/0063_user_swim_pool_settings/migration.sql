-- Persist user default swim pool length and unit
ALTER TYPE "enum_setting_category" ADD VALUE IF NOT EXISTS 'SWIM_POOL_LENGTH';
ALTER TYPE "enum_setting_category" ADD VALUE IF NOT EXISTS 'SWIM_POOL_LENGTH_UNIT';
