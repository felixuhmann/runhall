/** Runs work one after the other. A failure goes to its caller and does not hold up the next. */
export function createQueue() {
  let last: Promise<unknown> = Promise.resolve();
  return <Result>(work: () => Promise<Result>) => {
    const result = last.then(work);
    last = result.catch(() => null);
    return result;
  };
}
