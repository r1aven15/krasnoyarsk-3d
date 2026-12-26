/**
 * Рельеф в «прогулочной» версии плоский: земля на нуле, поэтому heightAt()
 * всегда 0. Модуль держит тот же интерфейс, что и в кубической версии, чтобы
 * модели (БКЗ, Биг-Бен, Дворец спорта) переносились без правок.
 */

export const hasTerrain = () => false;

export const heightAt = () => 0;

export async function loadTerrain() {
  return false;
}
