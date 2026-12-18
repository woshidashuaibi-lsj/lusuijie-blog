import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import Navigation from '@/components/Navigation';
import { getChroniclePerson, type ChroniclePerson } from '@/lib/chronicleClient';
import styles from './chronicle.module.css';

export default function ChroniclePersonPage() {
  const router = useRouter();
  const bookId = router.isReady && typeof router.query.book === 'string' ? router.query.book : '';
  const personId = router.isReady && typeof router.query.person === 'string' ? router.query.person : '';
  const [person, setPerson] = useState<ChroniclePerson | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!bookId || !personId) return;
    let stopped = false;
    getChroniclePerson(bookId, personId)
      .then(detail => {
        if (!stopped) setPerson(detail);
      })
      .catch((err: unknown) => {
        if (!stopped) setError(err instanceof Error ? err.message : '读取生平失败');
      });
    return () => {
      stopped = true;
    };
  }, [bookId, personId]);

  return (
    <>
      <Head>
        <title>{person ? `${person.name} · 人物志` : '人物生平'}</title>
      </Head>
      <Navigation />
      <main className={styles.page}>
        <div className={styles.content}>
          <header className={styles.header}>
            <h1 className={styles.title}>{person?.name || '人物生平'}</h1>
            <Link className={styles.back} href={bookId ? `/book/chronicle/workbench?book=${bookId}` : '/book/chronicle'}>
              返回工作台
            </Link>
          </header>
          {error ? <p className={styles.error}>{error}</p> : null}
          {person ? (
            <>
              <p className={styles.progress}>{person.coverage}</p>
              <p className={styles.status}>{[person.branch, person.generation, person.roleLine].filter(Boolean).join(' · ')}</p>
              {person.kin.length > 0 ? (
                <div className={styles.people}>
                  {person.kin.map(item => (
                    <Link
                      key={`${item.label}-${item.personId}`}
                      className={styles.person}
                      href={`/book/chronicle/person?book=${bookId}&person=${item.personId}`}
                    >
                      <span className={styles.personName}>{item.name}</span>
                      <span className={styles.meta}>{item.label}</span>
                    </Link>
                  ))}
                </div>
              ) : null}
              <div className={styles.panel}>
                {person.events.length === 0 ? <p className={styles.empty}>还没有这个人的事件。</p> : null}
                {person.events.map(event => (
                  <article key={event.id}>
                    <h2>{event.chapterTitle}</h2>
                    {event.narrative ? <p className={styles.narrative}>{event.narrative}</p> : null}
                    <p>{event.summary}</p>
                    <p className={styles.quote}>{event.quote}</p>
                    <p className={styles.meta}>{[event.timeLabel, event.place].filter(Boolean).join(' · ')}</p>
                  </article>
                ))}
              </div>
            </>
          ) : null}
        </div>
      </main>
    </>
  );
}
