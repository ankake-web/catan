import { DROUGHT_HAND_LIMIT, DROUGHT_ROLLS } from '../engine/droughtAid';
import type { ReliefOptions } from '../types';

export function buildReliefSettings(
  current: ReliefOptions = {},
  disabled = false,
  onChange?: (options: ReliefOptions) => void,
): { element: HTMLFieldSetElement; read: () => ReliefOptions } {
  const element = document.createElement('fieldset');
  element.className = 'relief-settings';
  const title = document.createElement('legend');
  title.textContent = '救済ルール';
  element.append(title);
  const addOption = (name: string, description: string, active: boolean): HTMLInputElement => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.checked = active;
    input.disabled = disabled;
    const copy = document.createElement('span');
    const heading = document.createElement('strong');
    heading.textContent = name;
    const detail = document.createElement('small');
    detail.textContent = description;
    copy.append(heading, detail);
    label.append(input, copy);
    element.append(label);
    return input;
  };
  const friendly = addOption('親切な盗賊', '公開2点以下の人を盗賊から守る選択ルール。', current.friendlyRobber === true);
  const drought = addOption('資源が出ないときの補給',
    `7を除き${DROUGHT_ROLLS}回続けて産出を得られず、手札${DROUGHT_HAND_LIMIT}枚以下なら好きな資源を1枚。各自1対局1回の独自ルール。`,
    current.droughtAid === true);
  const read = (): ReliefOptions => ({ friendlyRobber: friendly.checked, droughtAid: drought.checked });
  element.addEventListener('change', () => onChange?.(read()));
  return { element, read };
}
