import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useEffect, useState } from 'react';
import Navigation from '@/components/Navigation';
import {
  createChronicleBook,
  createChronicleEpub,
  listChronicleBooks,
  type ChronicleBookSummary,
} from '@/lib/chronicleClient';
import styles from './chronicle.module.css';

export default function ChronicleIndexPage() {
  const router = useRouter();
  const [books, setBooks] = useState<ChronicleBookSummary[]>([]);
  const [title, setTitle] = useState('');
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);

  const reload = () => {
    listChronicleBooks()
      .then(setBooks)
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : '读取书单失败');
      });
  };

  useEffect(() => {
    reload();
  }, []);

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const bookTitle = title.trim();
      const created = /\.epub$/i.test(file.name)
        ? await createChronicleEpub({ title: bookTitle, filename: file.name, file })
        : await createChronicleBook({
          title: bookTitle || file.name.replace(/\.txt$/i, '') || '未命名小说',
          text: await file.text(),
        });
      router.push(`/book/chronicle/workbench?book=${created.bookId}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : '上传失败');
      setUploading(false);
    }
  };

  return (
    <>
      <Head>
        <title>人物志</title>
      </Head>
      <Navigation />
      <main className={styles.page}>
        <div className={styles.content}>
          <header className={styles.header}>
            <h1 className={styles.title}>人物志</h1>
            <Link className={styles.back} href="/book">返回书单</Link>
          </header>

          <form className={styles.upload} onSubmit={event => event.preventDefault()}>
            <label className={styles.label} htmlFor="chronicle-title">书名</label>
            <input
              id="chronicle-title"
              className={styles.input}
              value={title}
              onChange={event => setTitle(event.target.value)}
              placeholder="不填则使用文件名"
            />
            <label className={styles.label} htmlFor="chronicle-file">上传 txt 或 epub</label>
            <input
              id="chronicle-file"
              className={styles.file}
              type="file"
              accept=".txt,.epub,text/plain,application/epub+zip"
              disabled={uploading}
              onChange={event => {
                const file = event.target.files?.[0];
                void onFile(file);
              }}
            />
          </form>

          {error ? <p className={styles.error}>{error}</p> : null}

          {books.length === 0 ? (
            <p className={styles.empty}>还没有书。上传 txt 或 epub 后，这里会列出阅读进度。</p>
          ) : (
            <div className={styles.list}>
              {books.map(book => (
                <Link
                  key={book.id}
                  className={styles.row}
                  href={`/book/chronicle/workbench?book=${book.id}`}
                >
                  <span className={styles.bookTitle}>{book.title}</span>
                  <span className={styles.meta}>
                    {book.scannedThrough + 1} / {book.chapterCount} · {book.status}
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </main>
    </>
  );
}
