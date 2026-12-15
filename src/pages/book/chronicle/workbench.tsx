import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import Navigation from '@/components/Navigation';
import { getChronicleBook, type ChronicleBookDetail } from '@/lib/chronicleClient';
import styles from './chronicle.module.css';

type Tab = 'people' | 'family' | 'story';

const LATER_PHASE = '这一期只保存章节，关系和图在后面的阶段出现';

function reachedChapter(scannedThrough: number): number {
  return scannedThrough < 0 ? 0 : scannedThrough + 1;
}

function chapterTitles(book: ChronicleBookDetail): string[] {
  const seen = new Set<number>();
  const titles: string[] = [];
  const ordered = [...book.chapters].sort((a, b) => a.chapterIndex - b.chapterIndex || a.partIndex - b.partIndex);
  for (const chapter of ordered) {
    if (seen.has(chapter.chapterIndex)) continue;
    seen.add(chapter.chapterIndex);
    titles.push(chapter.title);
  }
  return titles;
}

export default function ChronicleWorkbenchPage() {
  const router = useRouter();
  const bookId = router.isReady && typeof router.query.book === 'string' ? router.query.book : '';
  const [book, setBook] = useState<ChronicleBookDetail | null>(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<Tab>('people');

  useEffect(() => {
    if (!router.isReady || !bookId) return;
    let stopped = false;
    let timer: ReturnType<typeof setInterval> | undefined;

    const load = async () => {
      try {
        const detail = await getChronicleBook(bookId);
        if (stopped) return detail.status;
        setBook(detail);
        setError('');
        return detail.status;
      } catch (err) {
        if (!stopped) setError(err instanceof Error ? err.message : '读取书籍失败');
        return '';
      }
    };

    const stopWhenSettled = (status: string) => {
      if ((status === 'complete' || status === 'failed') && timer) {
        clearInterval(timer);
        timer = undefined;
      }
    };

    load().then(status => {
      if (stopped) return;
      stopWhenSettled(status);
      if (timer) return;
      if (status === 'complete' || status === 'failed') return;
      timer = setInterval(() => {
        load().then(stopWhenSettled);
      }, 5000);
    });

    return () => {
      stopped = true;
      if (timer) clearInterval(timer);
    };
  }, [router.isReady, bookId]);

  const reached = book ? reachedChapter(book.scannedThrough) : 0;

  return (
    <>
      <Head>
        <title>{book ? `${book.title} · 人物志` : '人物志工作台'}</title>
      </Head>
      <Navigation />
      <main className={styles.page}>
        <div className={styles.content}>
          <header className={styles.header}>
            <h1 className={styles.title}>{book?.title || '人物志'}</h1>
            <Link className={styles.back} href="/book/chronicle">返回列表</Link>
          </header>

          {!bookId && router.isReady ? <p className={styles.empty}>缺少书籍</p> : null}
          {error ? <p className={styles.error}>{error}</p> : null}

          {book ? (
            <>
              <p className={styles.progress}>已连续读到第 {reached} 章</p>
              <p className={styles.status}>状态 {book.status}</p>
            </>
          ) : null}

          <div className={styles.tabs}>
            <button type="button" className={`${styles.tab} ${tab === 'people' ? styles.tabActive : ''}`} onClick={() => setTab('people')}>人物</button>
            <button type="button" className={`${styles.tab} ${tab === 'family' ? styles.tabActive : ''}`} onClick={() => setTab('family')}>家族脉络</button>
            <button type="button" className={`${styles.tab} ${tab === 'story' ? styles.tabActive : ''}`} onClick={() => setTab('story')}>故事线</button>
          </div>

          {tab === 'people' ? (
            <div className={styles.panel}>
              {book && chapterTitles(book).length > 0 ? (
                <ol className={styles.chapters}>
                  {chapterTitles(book).map((title, index) => <li key={`${index}-${title}`}>{title}</li>)}
                </ol>
              ) : (
                <p className={styles.empty}>章节还没读出来。</p>
              )}
            </div>
          ) : null}

          {tab === 'family' ? <div className={styles.panel}>{LATER_PHASE}</div> : null}
          {tab === 'story' ? <div className={styles.panel}>{LATER_PHASE}</div> : null}
        </div>
      </main>
    </>
  );
}
