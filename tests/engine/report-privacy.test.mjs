import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPublicReport, buildReport, issueUrl } from '../../js/ui/report.js';

test('公開範本採白名單，未知路由與任何臨床／文字輸入都不進公開 URL', () => {
  const data = {
    path: '/treatment', page: 'DUMMY_PAGE', headline: 'DUMMY_HEADLINE',
    inputs: { patient: { marker: 'DUMMY_INPUT' }, 'state:v1': 'DUMMY_SHARED' },
    summary: 'DUMMY_RESULT', ruleIds: ['DUMMY_RULE'], extra: 'DUMMY_EXTRA',
  };
  const full = buildReport(data, 'DUMMY_NOTE', { ua: 'DUMMY_UA', viewport: 'DUMMY_VIEW' });
  assert.match(full.body, /DUMMY_INPUT/);
  assert.match(full.body, /DUMMY_NOTE/);
  assert.match(full.body, /DUMMY_SHARED/);
  assert.match(buildPublicReport(data), /#\/treatment/);
  assert.doesNotMatch(buildPublicReport(data), /DUMMY_|state:v1/);
  assert.doesNotMatch(buildPublicReport({ ...data, path: '/treatment?DUMMY_INPUT' }), /DUMMY_|treatment/);
  assert.doesNotMatch(buildPublicReport({ ...data, path: 'DUMMY_ROUTE' }), /DUMMY_/);
  assert.equal(issueUrl(full), 'https://github.com/ancientsky/tbdrug/issues/new');
});
