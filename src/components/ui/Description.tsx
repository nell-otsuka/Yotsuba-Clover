import { useLayoutEffect, useRef, useState } from 'react';

/** Must match the `line-clamp` below. */
const LINES = 4;

interface DescriptionProps {
  text: string;
  className?: string;
}

/** Shows the first lines of a long text, and the rest when asked. */
export function Description({ text, className = '' }: DescriptionProps) {
  // Another text starts closed again
  return <Lines key={text} text={text} className={className} />;
}

function Lines({ text, className }: Required<DescriptionProps>) {
  const textRef = useRef<HTMLParagraphElement>(null);
  const [isLong, setIsLong] = useState(false);
  const [isOpen, setIsOpen] = useState(false);

  useLayoutEffect(() => {
    const el = textRef.current;
    if (!el) return;
    const measure = () => {
      // The button takes a line itself, so it has to hide more than one
      const lines = Math.round(el.scrollHeight / parseFloat(getComputedStyle(el).lineHeight));
      setIsLong(lines > LINES + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={`max-w-3xl text-sm leading-relaxed text-zinc-300 ${className}`}>
      <p ref={textRef} className={isLong && !isOpen ? 'line-clamp-4' : ''}>
        {text}
      </p>
      {isLong && (
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
          className="relative mt-1 font-medium text-zinc-100 transition-colors after:absolute after:-inset-x-2 after:-inset-y-2 hover:text-white"
        >
          {isOpen ? 'Show Less' : 'Show More'}
        </button>
      )}
    </div>
  );
}
