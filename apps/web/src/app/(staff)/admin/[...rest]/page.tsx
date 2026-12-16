import { notFound } from 'next/navigation';

/** Any address without a page: the 404 of this site, in the language of the visitor. */
export default function UnknownPage() {
  notFound();
}
