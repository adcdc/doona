import {useCallback, useEffect, useRef, useState} from 'react';
import {pinnedProfile} from '../../api/profiles';
import {sessionToken} from '../../api/session';
import {useLang, type Lang} from '../../i18n';
import {Button, Card, ConfirmDialog, Disclosure, InlineAlert, Kv, Link} from '../../ui/ui';

type UpdateState = 'idle' | 'running' | 'succeeded' | 'failed';

interface UpdateResponse {
  current_tag: string;
  arch?: string;
  repo?: string;
  updater_script_ready?: boolean;
  latest_tag?: string | null;
  has_update?: boolean;
  published_at?: string | null;
  release_url?: string | null;
  release_notes?: string | null;
  deb_name?: string | null;
  check_error?: string | null;
  state?: UpdateState;
  target_tag?: string | null;
  message?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
  log_tail?: string | null;
}

const COPY = {
  'zh-CN': {
    title: '系统更新',
    currentVersion: '当前版本',
    latestVersion: '最新版本',
    publishedAt: '发布时间',
    source: '更新源',
    status: '更新状态',
    stateIdle: '空闲',
    stateRunning: '正在更新',
    stateSucceeded: '更新成功',
    stateFailed: '更新失败',
    check: '检查更新',
    checking: '检查中…',
    updateNow: '立即更新',
    reinstall: '重新安装当前版本',
    reloadPage: '刷新页面',
    upToDate: '当前已是最新版本。',
    updateAvailable: (tag: string) => `发现新版本 ${tag}，可以一键更新。`,
    scriptMissing: '容器内未找到 /usr/local/bin/update-honk.sh，请先安装更新脚本后再使用网页更新。',
    unsupported: '当前后端不支持网页更新接口。',
    viewRelease: '查看 Release 详情',
    notes: '更新说明',
    logs: '更新日志',
    confirmTitle: '确认更新 honk-core',
    confirmLabel: '开始更新',
    confirmBody: (tag: string) =>
      `即将把 honk-core 更新到 ${tag}。更新前会自动备份数据库与旧版程序，期间服务会重启并短暂断开几秒；若启动失败会自动回滚。`,
    starting: '正在启动更新任务…',
    restarting: '服务正在更新或重启，正在等待恢复…',
    succeededBanner: (tag: string) => `已成功更新到 ${tag}，请刷新页面以加载新版界面。`,
    failedBanner: (msg: string) => `更新失败：${msg}`,
    checkFailed: (msg: string) => `检查更新失败：${msg}`
  },
  'zh-TW': {
    title: '系統更新',
    currentVersion: '目前版本',
    latestVersion: '最新版本',
    publishedAt: '發布時間',
    source: '更新來源',
    status: '更新狀態',
    stateIdle: '閒置',
    stateRunning: '正在更新',
    stateSucceeded: '更新成功',
    stateFailed: '更新失敗',
    check: '檢查更新',
    checking: '檢查中…',
    updateNow: '立即更新',
    reinstall: '重新安裝目前版本',
    reloadPage: '重新整理頁面',
    upToDate: '目前已經是最新版本。',
    updateAvailable: (tag: string) => `發現新版本 ${tag}，可一鍵更新。`,
    scriptMissing: '容器內找不到 /usr/local/bin/update-honk.sh，請先安裝更新腳本。',
    unsupported: '目前後端不支援網頁更新介面。',
    viewRelease: '檢視 Release 詳情',
    notes: '更新說明',
    logs: '更新日誌',
    confirmTitle: '確認更新 honk-core',
    confirmLabel: '開始更新',
    confirmBody: (tag: string) =>
      `即將把 honk-core 更新到 ${tag}。更新前會自動備份資料庫與舊版程式，期間服務會重啟並短暫中斷幾秒；若啟動失敗會自動回滾。`,
    starting: '正在啟動更新任務…',
    restarting: '服務正在更新或重啟，等待恢復中…',
    succeededBanner: (tag: string) => `已成功更新到 ${tag}，請重新整理頁面載入新版介面。`,
    failedBanner: (msg: string) => `更新失敗：${msg}`,
    checkFailed: (msg: string) => `檢查更新失敗：${msg}`
  },
  en: {
    title: 'System update',
    currentVersion: 'Current version',
    latestVersion: 'Latest version',
    publishedAt: 'Published',
    source: 'Source',
    status: 'Update status',
    stateIdle: 'Idle',
    stateRunning: 'Updating',
    stateSucceeded: 'Succeeded',
    stateFailed: 'Failed',
    check: 'Check for updates',
    checking: 'Checking…',
    updateNow: 'Update now',
    reinstall: 'Reinstall current version',
    reloadPage: 'Reload page',
    upToDate: 'You are running the latest version.',
    updateAvailable: (tag: string) => `New version ${tag} is available.`,
    scriptMissing: 'Updater script /usr/local/bin/update-honk.sh was not found on the host.',
    unsupported: 'This backend does not expose the web updater endpoint.',
    viewRelease: 'View release',
    notes: 'Release notes',
    logs: 'Update log',
    confirmTitle: 'Confirm honk-core update',
    confirmLabel: 'Start update',
    confirmBody: (tag: string) =>
      `honk-core will be updated to ${tag}. The database and previous binary are backed up first, and the service will restart briefly (with automatic rollback on startup failure).`,
    starting: 'Starting update job…',
    restarting: 'Updating or restarting honk-core, waiting for it to come back…',
    succeededBanner: (tag: string) => `Updated to ${tag}. Reload the page to load the new UI.`,
    failedBanner: (msg: string) => `Update failed: ${msg}`,
    checkFailed: (msg: string) => `Failed to check for updates: ${msg}`
  }
} as const;

function pickCopy(lang: Lang) {
  if (lang === 'zh-CN' || lang === 'zh-TW') return COPY[lang];
  return COPY.en;
}

function resolveConnection(fallbackBase: string, fallbackToken: string): {base: string; bearer: string} {
  const profile = pinnedProfile();
  const base = (profile?.api || fallbackBase || '').trim().replace(/\/+$/, '');
  const bearer = (profile?.api ? sessionToken(profile.id, profile.api) : null) || profile?.token || fallbackToken || '';
  return {base, bearer};
}

function buildUrl(baseUrl: string, query: string): string {
  const base = baseUrl.trim().replace(/\/+$/, '');
  return `${base}/api/v1/x-honk/system/update${query}`;
}

export function SystemUpdateCard({baseUrl, token, disabled}: {baseUrl: string; token: string; disabled?: boolean}) {
  const lang = useLang();
  const c = pickCopy(lang);
  const [info, setInfo] = useState<UpdateResponse | null>(null);
  const [unsupported, setUnsupported] = useState(false);
  const [checking, setChecking] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [starting, setStarting] = useState(false);
  const [polling, setPolling] = useState(false);
  const [justSucceeded, setJustSucceeded] = useState(false);
  const [transientOffline, setTransientOffline] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);
  const initialTagRef = useRef<string | null>(null);
  const targetTagRef = useRef<string | null>(null);
  const seenRunningRef = useRef(false);

  const makeHeaders = useCallback((bearer: string, json = false): HeadersInit => {
    const headers: Record<string, string> = {Accept: 'application/json'};
    if (json) headers['Content-Type'] = 'application/json';
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    return headers;
  }, []);

  const fetchStatus = useCallback(
    async (checkRemote: boolean): Promise<UpdateResponse | null> => {
      const {base, bearer} = resolveConnection(baseUrl, token);
      const url = buildUrl(base, checkRemote ? '?check=1' : '?status_only=1');
      const response = await fetch(url, {
        method: 'GET',
        headers: makeHeaders(bearer, false),
        credentials: 'include',
        cache: 'no-store'
      });
      if (response.status === 404) {
        setUnsupported(true);
        return null;
      }
      const data = (await response.json()) as UpdateResponse & {error?: {message?: string}};
      if (!response.ok) {
        throw new Error(data.error?.message ?? `HTTP ${response.status}`);
      }
      setUnsupported(false);
      setInfo(prev => ({
        ...prev,
        ...data,
        latest_tag: checkRemote ? data.latest_tag : (data.latest_tag ?? prev?.latest_tag ?? null),
        has_update: checkRemote ? data.has_update : (data.has_update ?? prev?.has_update),
        published_at: checkRemote ? data.published_at : (data.published_at ?? prev?.published_at ?? null),
        release_url: checkRemote ? data.release_url : (data.release_url ?? prev?.release_url ?? null),
        release_notes: checkRemote ? data.release_notes : (data.release_notes ?? prev?.release_notes ?? null),
        deb_name: checkRemote ? data.deb_name : (data.deb_name ?? prev?.deb_name ?? null)
      }));
      return data;
    },
    [baseUrl, token, makeHeaders]
  );

  useEffect(() => {
    if (disabled) return;
    let active = true;
    void fetchStatus(false)
      .then(data => {
        if (!active || !data) return;
        if (data.state === 'running') {
          seenRunningRef.current = true;
          targetTagRef.current = data.target_tag ?? null;
          setPolling(true);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [disabled, fetchStatus]);

  useEffect(() => {
    if (!polling || disabled) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      void fetchStatus(false)
        .then(data => {
          if (cancelled || !data) return;
          setTransientOffline(false);
          if (data.state === 'running') {
            seenRunningRef.current = true;
            return;
          }
          const switched = targetTagRef.current !== null && data.current_tag === targetTagRef.current && data.current_tag !== initialTagRef.current;
          if (data.state === 'succeeded' || switched) {
            setPolling(false);
            setJustSucceeded(true);
            setErrorText(null);
            return;
          }
          if (data.state === 'failed') {
            setPolling(false);
            setErrorText(data.message ?? 'unknown error');
            return;
          }
          if (seenRunningRef.current && data.state === 'idle') {
            setPolling(false);
          }
        })
        .catch(() => {
          if (!cancelled) setTransientOffline(true);
        });
    }, 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [polling, disabled, fetchStatus]);

  if (disabled) return null;

  const handleCheck = async () => {
    setChecking(true);
    setJustSucceeded(false);
    setErrorText(null);
    try {
      const data = await fetchStatus(true);
      if (data?.check_error) setErrorText(c.checkFailed(data.check_error));
    } catch (error) {
      setErrorText(c.checkFailed(error instanceof Error ? error.message : String(error)));
    } finally {
      setChecking(false);
    }
  };

  const handleStartUpdate = async () => {
    const tag = info?.latest_tag ?? undefined;
    const force = info ? !info.has_update : false;
    setStarting(true);
    setJustSucceeded(false);
    setErrorText(null);
    initialTagRef.current = info?.current_tag ?? null;
    targetTagRef.current = tag ?? null;
    seenRunningRef.current = false;
    try {
      const {base, bearer} = resolveConnection(baseUrl, token);
      const response = await fetch(buildUrl(base, ''), {
        method: 'POST',
        headers: makeHeaders(bearer, true),
        credentials: 'include',
        body: JSON.stringify({tag, force})
      });
      const data = (await response.json()) as {state?: UpdateState; target_tag?: string; message?: string; error?: {message?: string}};
      if (!response.ok) {
        throw new Error(data.error?.message ?? `HTTP ${response.status}`);
      }
      targetTagRef.current = data.target_tag ?? tag ?? null;
      seenRunningRef.current = true;
      setConfirmOpen(false);
      setInfo(prev => (prev ? {...prev, state: 'running', target_tag: targetTagRef.current, message: data.message ?? c.starting} : prev));
      setPolling(true);
    } catch (error) {
      setConfirmOpen(false);
      setErrorText(c.failedBanner(error instanceof Error ? error.message : String(error)));
    } finally {
      setStarting(false);
    }
  };

  const stateLabel =
    polling || info?.state === 'running'
      ? c.stateRunning
      : justSucceeded
        ? c.stateSucceeded
        : info?.state === 'failed'
          ? c.stateFailed
          : c.stateIdle;

  const kvItems: Array<[string, string]> = [];
  if (info?.current_tag) kvItems.push([c.currentVersion, info.current_tag]);
  if (info?.latest_tag) kvItems.push([c.latestVersion, info.latest_tag]);
  if (info?.published_at) kvItems.push([c.publishedAt, new Date(info.published_at).toLocaleString()]);
  if (info?.repo) kvItems.push([c.source, info.repo]);
  if (info) kvItems.push([c.status, stateLabel]);

  const targetDisplay = info?.latest_tag ?? info?.target_tag ?? '';
  const canUpdate = Boolean(info?.latest_tag && info?.updater_script_ready && !polling && !starting);

  return (
    <Card level={2} title={c.title}>
      {unsupported && <InlineAlert tone="notice">{c.unsupported}</InlineAlert>}
      {!unsupported && (
        <>
          {kvItems.length > 0 && <Kv items={kvItems} />}
          {info && info.updater_script_ready === false && <InlineAlert tone="notice">{c.scriptMissing}</InlineAlert>}
          {(polling || transientOffline) && (
            <InlineAlert tone="informative">{transientOffline ? c.restarting : (info?.message ?? c.starting)}</InlineAlert>
          )}
          {!polling && justSucceeded && info && (
            <InlineAlert
              tone="informative"
              onClose={() => setJustSucceeded(false)}
              action={
                <Button accent onPress={() => window.location.reload()}>
                  {c.reloadPage}
                </Button>
              }
            >
              {c.succeededBanner(info.target_tag ?? info.current_tag)}
            </InlineAlert>
          )}
          {!polling && !justSucceeded && info?.has_update && info.latest_tag && (
            <InlineAlert tone="informative">{c.updateAvailable(info.latest_tag)}</InlineAlert>
          )}
          {!polling && !justSucceeded && info?.latest_tag && info.has_update === false && !errorText && (
            <p className="rp-label">{c.upToDate}</p>
          )}
          {errorText && <InlineAlert tone="negative">{errorText}</InlineAlert>}
          <div className="rp-cluster">
            <Button onPress={() => void handleCheck()} isPending={checking} isDisabled={polling || starting}>
              {checking ? c.checking : c.check}
            </Button>
            {canUpdate && info?.has_update && (
              <Button accent onPress={() => setConfirmOpen(true)}>
                {c.updateNow}
              </Button>
            )}
            {canUpdate && info && !info.has_update && (
              <Button onPress={() => setConfirmOpen(true)}>{c.reinstall}</Button>
            )}
            {info?.release_url && (
              <Link appearance="button" href={info.release_url} external>
                {c.viewRelease}
              </Link>
            )}
          </div>
          {info?.release_notes && (
            <Disclosure title={c.notes}>
              <pre style={{whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 240, overflow: 'auto', margin: 0, fontSize: 12}}>
                {info.release_notes}
              </pre>
            </Disclosure>
          )}
          {info?.log_tail && (
            <Disclosure title={c.logs} defaultExpanded={polling || info.state === 'failed'}>
              <pre style={{whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 240, overflow: 'auto', margin: 0, fontSize: 12}}>
                {info.log_tail}
              </pre>
            </Disclosure>
          )}
        </>
      )}
      {confirmOpen && (
        <ConfirmDialog
          title={c.confirmTitle}
          isOpen
          onCancel={() => setConfirmOpen(false)}
          onConfirm={() => void handleStartUpdate()}
          tone="accent"
          confirmLabel={c.confirmLabel}
          isPending={starting}
        >
          <p className="rp-label">{c.confirmBody(targetDisplay)}</p>
        </ConfirmDialog>
      )}
    </Card>
  );
}
