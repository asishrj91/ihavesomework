import { tools, getToolsByCategory } from '../../../tools';
import i18n from '../../../i18n';

it('registers the resume builder in the live Career tools category', () => {
  const tool = tools.find(item => item.path === 'career/resume-builder');
  expect(tool).toBeDefined();
  expect(tool?.type).toBe('career');
  const category = getToolsByCategory([], i18n.t).find(item => item.type === 'career');
  expect(category?.tools).toContain(tool);
});
