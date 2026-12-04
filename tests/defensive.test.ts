import { describe, expect, it } from 'vitest';
import { App } from 'obsidian-test-mocks/obsidian';
import { findCaseTwin, folderNotePath, holdRemovals, parseIconizeData, removalAllowed } from '../src/mirror';
import { MirrorEngine, type Ledger } from '../src/engine';
import { DEFAULT_SETTINGS, effectiveOptions, normalizeSettings } from '../src/settings';
import IconFrontmatterMirrorPlugin, { normalizeLedger } from '../src/main';
import manifest from '../manifest.json';

describe('defensive edge cases', () => {
	it('parses Iconize data prefixed with a UTF-8 BOM and rejects non-string input', () => {
		const parsed = parseIconizeData('\uFEFF{"A.md":"LiHouse","settings":{"iconInFrontmatterFieldName":"icon"}}');
		expect(parsed.ok).toBe(true);
		if (parsed.ok) {
			expect(parsed.icons['A.md']).toEqual({ icon: 'LiHouse', color: null });
			expect(parsed.iconField).toBe('icon');
		}
		expect(parseIconizeData(null as unknown as string)).toEqual({ ok: false, error: 'not valid JSON' });
	});

	it('normalizes Windows backslashes and trailing slashes in folderNotePath', () => {
		expect(folderNotePath('Projects\\Alpha\\', 'same-name')).toBe('Projects/Alpha/Alpha.md');
		expect(folderNotePath('Projects\\Alpha\\', 'index')).toBe('Projects/Alpha/index.md');
		expect(folderNotePath('/Notes/', 'same-name')).toBe('Notes/Notes.md');
		expect(folderNotePath('/', 'index')).toBe('index.md');
		expect(folderNotePath('', 'same-name')).toBe('');
	});

	it('guards NaN and non-finite inputs in removalAllowed, holdRemovals, findCaseTwin, and normalizeSettings', () => {
		expect(removalAllowed(Number.NaN, 100)).toBe(false);
		expect(removalAllowed(200, Number.NaN)).toBe(false);
		expect(removalAllowed(Number.NaN, undefined)).toBe(true);
		expect(holdRemovals(Number.NaN, 0, 10)).toBe(false);
		expect(holdRemovals(-3, 0, 10)).toBe(false);
		expect(holdRemovals(2, 0, Number.NaN)).toBe(false);
		expect(holdRemovals(11, 5, 5, Number.NaN)).toBe(true);
		expect(findCaseTwin(['icon', 'Icon'], '')).toBeNull();
		expect(normalizeSettings({ pollSeconds: Number.NaN })).toEqual(DEFAULT_SETTINGS);
	});

	it('strips empty and prototype-polluting keys in normalizeLedger', () => {
		const raw = JSON.parse('{"":{"icon":"LiA"},"__proto__":{"icon":"LiB"},"A.md":{"":"x","constructor":"y","icon":"LiHouse"}}');
		expect(normalizeLedger(raw)).toEqual({ 'A.md': { icon: 'LiHouse' } });
	});

	it('handles UTF-8 BOM in community-plugins.json and guards MirrorEngine operations after stop()', async () => {
		const app = App.createConfigured__({ files: { 'A.md': 'Body' } }) as any;
		await app.vault.adapter.mkdir('.obsidian/plugins/obsidian-icon-folder');
		await app.vault.adapter.write('.obsidian/community-plugins.json', '\uFEFF["obsidian-icon-folder"]');
		await app.vault.adapter.write('.obsidian/plugins/obsidian-icon-folder/data.json', '\uFEFF{"A.md":"LiHouse"}');
		const ledger: Ledger = {};
		const engine = new MirrorEngine({
			app,
			options: (i, c, r) => effectiveOptions(DEFAULT_SETTINGS, false, i, c, r),
			ledger: () => ledger,
			save: async () => {},
			changed: () => {},
			notify: () => {},
		});
		await engine.run(true);
		expect(engine.status.iconizeEnabled).toBe(true);
		expect(ledger).toEqual({ 'A.md': { icon: 'LiHouse' } });

		engine.stop();
		expect(await engine.applyHeldRemovals()).toBe(0);
		expect(await engine.retireProperty('icon')).toBe(0);
		expect(await engine.resolveConflicts([{ path: 'A.md', property: 'icon', current: 'x', iconize: 'LiStar' }])).toBe(0);
		engine.renamed('B.md', 'A.md');
		engine.deleted('A.md');
		expect(ledger).toEqual({ 'A.md': { icon: 'LiHouse' } });
	});

	it('cleans up engine and state safely on plugin onunload()', () => {
		const app = App.createConfigured__({ files: {} });
		const plugin = new IconFrontmatterMirrorPlugin(app as never, manifest as never);
		plugin.onunload();
		expect(plugin.engine).toBeNull();
		expect(plugin.pro).toBeNull();
	});
});
