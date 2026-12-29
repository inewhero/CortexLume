import type { HeadModel } from '@cortexlume/core';
import type { Vec3 } from '@cortexlume/contracts';

type FieldModel = { head: HeadModel; markers: { label: string; rasMm: Vec3 }[] };
let current: FieldModel | undefined;

export function registerFieldModel(head: HeadModel, markers: FieldModel['markers']) {
  const value = { head, markers };
  current = value;
  return () => {
    if (current === value) current = undefined;
  };
}

export function getFieldModel() {
  if (!current?.markers.length) throw new Error('Wait for the head model and landmarks to load.');
  return current;
}
