import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, MenuItem, Slider, TextField, Typography } from '@mui/material';
import QRCode from 'qrcode';
import './style.css';

type CardImage = {
  id: string;
  src: string;
  fit: 'fit' | 'fill' | 'custom';
  cropX: number;
  cropY: number;
};
type Card = {
  id: string;
  name: string;
  role: string;
  company: string;
  email: string;
  phone: string;
  website: string;
  location: string;
  color: string;
  style: string;
  theme: string;
  linkedin: string;
  instagram: string;
  photo: string;
  images: CardImage[];
  back: string;
  backPhoto: string;
  backShowQR: boolean;
  backShowContact: boolean;
  size: string;
  qrMode: string;
  font: string;
  align: string;
  pattern: string;
  qrDark: string;
  qrLight: string;
  qrLogo: boolean;
  x: number;
  y: number;
  customUrl: string;
  elementLayout: Record<
    string,
    { x: number; y: number; size: number; z?: number }
  >;
};
const blank = (): Card => ({
  id: crypto.randomUUID(),
  name: '',
  role: '',
  company: '',
  email: '',
  phone: '',
  website: '',
  location: '',
  color: '#6546d7',
  style: 'modern',
  theme: 'midnight',
  linkedin: '',
  instagram: '',
  photo: '',
  images: [],
  back: '',
  backPhoto: '',
  backShowQR: false,
  backShowContact: false,
  size: 'standard',
  qrMode: 'contact',
  font: 'Arial',
  align: 'left',
  pattern: 'glow',
  qrDark: '#17152a',
  qrLight: '#ffffff',
  qrLogo: false,
  x: 0,
  y: 0,
  customUrl: '',
  elementLayout: {}
});
const cardTemplates = [
  ['midnight', 'Midnight studio', '#29233e', '#6546d7', 'Arial', 'glow'],
  ['paper', 'Editorial', '#f8f6f0', '#6546d7', 'Georgia', 'plain'],
  ['ocean', 'Ocean blue', '#144c70', '#4acbda', 'Arial', 'glow'],
  ['forest', 'Botanical', '#133e2b', '#82c99e', 'Georgia', 'plain'],
  ['sunset', 'Creative sunset', '#8e3d58', '#ffb078', 'Trebuchet MS', 'glow'],
  ['royal', 'Royal signature', '#382057', '#d5b36b', 'Georgia', 'plain'],
  ['lavender', 'Lavender studio', '#eee9ff', '#7659bd', 'Arial', 'dots'],
  ['terracotta', 'Clay & craft', '#f4e3d7', '#a55235', 'Georgia', 'plain'],
  ['mint', 'Fresh mint', '#e1f4e9', '#28745d', 'Verdana', 'plain'],
  ['noir', 'Noir gold', '#17191e', '#d8b978', 'Georgia', 'stripes'],
  ['peach', 'Peach social', '#ffe8de', '#af5646', 'Trebuchet MS', 'dots'],
  ['slate', 'Slate professional', '#253748', '#9bc6ec', 'Arial', 'plain']
].map(([theme, name, background, color, font, pattern]) => ({
  theme,
  name,
  background,
  color,
  font,
  pattern
}));
const key = 'ihavesomework-business-card';
const safeParse = (value: string) => {
  try {
    const decoded = JSON.parse(decodeURIComponent(value));
    return { ...blank(), ...decoded };
  } catch {
    return null;
  }
};
function readInitial() {
  const shared = location.hash.startsWith('#card=')
    ? safeParse(location.hash.slice(6))
    : null;
  if (shared) return { cards: [shared], active: shared.id };
  try {
    const saved = JSON.parse(localStorage.getItem(key) || 'null');
    if (Array.isArray(saved?.cards) && saved.cards.length) {
      const cards: Card[] = saved.cards.map((item: Partial<Card>) => ({
        ...blank(),
        ...item,
        images: Array.isArray(item.images) ? item.images : [],
        elementLayout:
          item.elementLayout && typeof item.elementLayout === 'object'
            ? item.elementLayout
            : {}
      }));
      return {
        cards,
        active: cards.some((item) => item.id === saved.active)
          ? saved.active
          : cards[0].id
      };
    }
  } catch {
    /* recover with a blank card */
  }
  const card = blank();
  return { cards: [card], active: card.id };
}
const esc = (value: string) =>
  value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
const colorLuminance = (hex: string) => {
  const rgb = hex
    .replace('#', '')
    .match(/.{2}/g)
    ?.map((v) => parseInt(v, 16) / 255) || [0, 0, 0];
  const channels = rgb.map((v) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};
const contrastRatio = (a: string, b: string) => {
  const l1 = colorLuminance(a),
    l2 = colorLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
};
function PrintCard({ card, side }: { card: Card; side: 'front' | 'back' }) {
  return (
    <article
      className={`business-card-print-item business-card-preview business-card-${card.style} business-card-theme-${card.theme} business-card-${side} business-card-pattern-${card.pattern}`}
      style={{ '--card-accent': card.color } as React.CSSProperties}
    >
      {side === 'front' ? (
        <>
          {card.photo && (
            <img className="business-card-photo" src={card.photo} alt="" />
          )}
          <div className="business-card-copy">
            <div className="business-card-brand">
              {card.company || 'YOUR BRAND'}
            </div>
            <div className="business-card-person">
              {card.name || 'Your name'}
            </div>
            <div className="business-card-role">{card.role}</div>
            <div className="business-card-contact">
              {[card.email, card.phone, card.website, card.location]
                .filter(Boolean)
                .map((v, i) => (
                  <span key={i}>{v}</span>
                ))}
            </div>
          </div>
          {card.images?.map((image) => (
            <img
              key={image.id}
              className="business-card-image-layer"
              src={image.src}
              alt=""
            />
          ))}
        </>
      ) : (
        <>
          <div className="business-card-back-message">
            {card.back || 'Thank you for connecting.'}
          </div>
          {card.backPhoto && (
            <img
              className="business-card-back-image"
              src={card.backPhoto}
              alt=""
            />
          )}
          {card.backShowContact && (
            <div className="business-card-back-contact">
              {[
                card.email,
                card.phone,
                card.website,
                card.linkedin,
                card.instagram
              ]
                .filter(Boolean)
                .map((v, i) => (
                  <span key={i}>{v}</span>
                ))}
            </div>
          )}
        </>
      )}
    </article>
  );
}
export default function BusinessCardMaker() {
  const [initial] = useState(readInitial);
  const [viewerMode] = useState(() => location.hash.startsWith('#card='));
  const [cards, setCards] = useState<Card[]>(initial.cards);
  const [activeId, setActiveId] = useState(initial.active);
  const [panel, setPanel] = useState('details');
  const [cleanPreview, setCleanPreview] = useState(false);
  const [qr, setQr] = useState('');
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [selectedElement, setSelectedElement] = useState('name');
  const [handlePosition, setHandlePosition] = useState({ left: 0, top: 0 });
  const [status, setStatus] = useState(
    'Draft saves automatically in this browser.'
  );
  const elementDrag = useRef<{
    id: string;
    pointerId: number;
    startX: number;
    startY: number;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const resizeDrag = useRef<{
    id: string;
    pointerId: number;
    startX: number;
    size: number;
    width: number;
  } | null>(null);
  const [printAll, setPrintAll] = useState(false);
  const [guidesOn, setGuidesOn] = useState(false);
  const [snapOn, setSnapOn] = useState(true);
  const past = useRef<Card[]>([]);
  const future = useRef<Card[]>([]);
  const lastCard = useRef('');
  const historyMode = useRef(false);
  const cardRef = useRef<HTMLElement>(null);
  const card = cards.find((item) => item.id === activeId) || cards[0];
  const selectedImage = (card.images || []).find(
    (image) => 'image:' + image.id === selectedElement
  );
  useLayoutEffect(() => {
    const stage = cardRef.current;
    const element = stage?.querySelector<HTMLElement>(
      `[data-card-element="${selectedElement}"]`
    );
    if (!stage || !element) {
      setHandlePosition({ left: -100, top: -100 });
      return;
    }
    const positionHandle = () => {
      const stageRect = stage.getBoundingClientRect();
      const rect = element.getBoundingClientRect();
      setHandlePosition({
        left: Math.max(
          0,
          Math.min(stage.clientWidth - 22, rect.right - stageRect.left - 12)
        ),
        top: Math.max(
          0,
          Math.min(stage.clientHeight - 22, rect.bottom - stageRect.top - 12)
        )
      });
    };
    positionHandle();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(positionHandle);
    observer.observe(stage);
    observer.observe(element);
    return () => observer.disconnect();
  }, [
    selectedElement,
    card.elementLayout,
    card.name,
    card.company,
    card.role,
    card.email,
    card.phone,
    card.photo,
    card.backPhoto,
    card.back,
    card.size,
    card.images,
    card.backShowQR,
    card.backShowContact,
    qr,
    side
  ]);
  useEffect(() => {
    try {
      if (!viewerMode)
        localStorage.setItem(key, JSON.stringify({ cards, active: activeId }));
    } catch {
      setStatus('Storage is full. Export a backup or remove a large photo.');
    }
  }, [cards, activeId, viewerMode]);
  useEffect(() => {
    const snapshot = JSON.stringify(card);
    if (lastCard.current && JSON.parse(lastCard.current).id !== card.id) {
      past.current = [];
      future.current = [];
      lastCard.current = '';
    }
    if (
      lastCard.current &&
      snapshot !== lastCard.current &&
      !historyMode.current
    ) {
      past.current = [...past.current, JSON.parse(lastCard.current)].slice(-40);
      future.current = [];
    }
    lastCard.current = snapshot;
    historyMode.current = false;
  }, [card]);
  useEffect(() => {
    const resetPrint = () => setPrintAll(false);
    window.addEventListener('afterprint', resetPrint);
    return () => window.removeEventListener('afterprint', resetPrint);
  }, []);
  const contact = useMemo(
    () =>
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${esc(card.name)}`,
        `ORG:${esc(card.company)}`,
        `TITLE:${esc(card.role)}`,
        `EMAIL:${esc(card.email)}`,
        `TEL:${esc(card.phone)}`,
        `URL:${esc(card.website)}`,
        `ADR:;;${esc(card.location)};;;;`,
        card.linkedin && `X-SOCIALPROFILE;TYPE=linkedin:${esc(card.linkedin)}`,
        card.instagram &&
          `X-SOCIALPROFILE;TYPE=instagram:${esc(card.instagram)}`,
        'END:VCARD'
      ]
        .filter(Boolean)
        .join('\n'),
    [card]
  );
  const qrValue =
    card.qrMode === 'website'
      ? card.website
      : card.qrMode === 'linkedin'
        ? card.linkedin
        : card.qrMode === 'instagram'
          ? card.instagram
          : card.qrMode === 'custom'
            ? card.customUrl
            : contact;
  const qrContrast = contrastRatio(
    card.qrDark || '#17152a',
    card.qrLight || '#ffffff'
  );
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(qrValue || contact, {
      width: 400,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: card.qrDark || '#17152a',
        light: card.qrLight || '#ffffff'
      }
    })
      .then((value) => {
        if (active) setQr(value);
      })
      .catch(() => setQr(''));
    return () => {
      active = false;
    };
  }, [contact, qrValue, card.qrDark, card.qrLight]);
  const update = (field: keyof Card, value: string | boolean) =>
    setCards((old) =>
      old.map((item) =>
        item.id === activeId ? { ...item, [field]: value } : item
      )
    );
  const element = card.elementLayout?.[selectedElement] || {
    x: 0,
    y: 0,
    size: 100
  };
  const updateElement = (
    patch: Partial<{ x: number; y: number; size: number; z: number }>
  ) =>
    setCards((old) =>
      old.map((item) =>
        item.id === activeId
          ? {
              ...item,
              elementLayout: {
                ...(item.elementLayout || {}),
                [selectedElement]: { ...element, ...patch }
              }
            }
          : item
      )
    );
  const elementStyle = (id: string): React.CSSProperties => {
    const value = card.elementLayout?.[id] || { x: 0, y: 0, size: 100, z: 2 };
    const width = cardRef.current?.clientWidth || 300;
    const height = cardRef.current?.clientHeight || 170;
    return {
      transform: `translate(${(value.x * width) / 100}px,${
        (value.y * height) / 100
      }px) scale(${value.size / 100})`,
      transformOrigin: 'center',
      cursor: cleanPreview ? 'default' : 'move',
      outline:
        !cleanPreview && selectedElement === id
          ? '1px dashed #a896ff'
          : undefined,
      position: 'relative',
      zIndex: value.z || 2,
      ...(id.startsWith('image:') || id === 'backImage'
        ? {
            position: 'absolute',
            left: '50%',
            top: '50%',
            zIndex: value.z || 2,
            width: '24%',
            height: '45%',
            objectFit:
              card.images.find((image) => 'image:' + image.id === id)?.fit ===
              'fit'
                ? 'contain'
                : 'cover',
            objectPosition: (() => {
              const image = card.images.find(
                (image) => 'image:' + image.id === id
              );
              return image?.fit === 'custom'
                ? `${image.cropX}% ${image.cropY}%`
                : 'center';
            })()
          }
        : {})
    } as React.CSSProperties;
  };
  const restoreHistory = (direction: 'undo' | 'redo') => {
    const source = direction === 'undo' ? past.current : future.current;
    const target = direction === 'undo' ? future.current : past.current;
    if (!source.length) return;
    target.push(JSON.parse(JSON.stringify(card)));
    const next = source.pop()!;
    historyMode.current = true;
    setCards((old) => old.map((item) => (item.id === activeId ? next : item)));
  };
  const moveLayer = (step: number) => {
    const z = element.z || 2;
    updateElement({ z: Math.max(1, Math.min(20, z + step)) });
  };
  const addImages = (files: FileList | null) => {
    if (!files) return;
    const room = 5 - (card.images || []).length;
    const selected = Array.from(files).slice(0, room);
    let rejected = Array.from(files).length > room;
    const additions: CardImage[] = [];
    let pending = selected.length;
    selected.forEach((file) => {
      if (!file.type.startsWith('image/') || file.size > 750_000) {
        rejected = true;
        pending--;
        if (pending === 0) finish();
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        additions.push({
          id: crypto.randomUUID(),
          src: String(reader.result),
          fit: 'fit',
          cropX: 50,
          cropY: 50
        });
        pending--;
        if (pending === 0) finish();
      };
      reader.onerror = () => {
        rejected = true;
        pending--;
        if (pending === 0) finish();
      };
      reader.readAsDataURL(file);
    });
    function finish() {
      if (additions.length) {
        setCards((old) =>
          old.map((item) =>
            item.id === activeId
              ? { ...item, images: [...(item.images || []), ...additions] }
              : item
          )
        );
        setSelectedElement('image:' + additions[0].id);
      }
      setStatus(
        rejected
          ? 'Added supported images. Limit: five layers, 750 KB each.'
          : 'Images added to your card.'
      );
    }
  };
  const updateImage = (id: string, patch: Partial<CardImage>) =>
    setCards((old) =>
      old.map((item) =>
        item.id === activeId
          ? {
              ...item,
              images: (item.images || []).map((image) =>
                image.id === id ? { ...image, ...patch } : image
              )
            }
          : item
      )
    );
  const elementPointer = (id: string) => ({
    onPointerDown: (event: React.PointerEvent<HTMLElement>) => {
      if (cleanPreview) return;
      event.preventDefault();
      event.stopPropagation();
      setSelectedElement(id);
      const rect = cardRef.current?.getBoundingClientRect();
      if (!rect) return;
      elementDrag.current = {
        id,
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        x: card.elementLayout?.[id]?.x || 0,
        y: card.elementLayout?.[id]?.y || 0,
        width: rect.width,
        height: rect.height
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLElement>) => {
      const drag = elementDrag.current;
      if (!drag || drag.id !== id || drag.pointerId !== event.pointerId) return;
      const x = Math.max(
        -45,
        Math.min(
          45,
          Math.round(
            drag.x + ((event.clientX - drag.startX) / drag.width) * 100
          )
        )
      );
      const y = Math.max(
        -45,
        Math.min(
          45,
          Math.round(
            drag.y + ((event.clientY - drag.startY) / drag.height) * 100
          )
        )
      );
      setCards((old) =>
        old.map((item) =>
          item.id === activeId
            ? {
                ...item,
                elementLayout: {
                  ...(item.elementLayout || {}),
                  [id]: {
                    ...(item.elementLayout?.[id] || { size: 100, x: 0, y: 0 }),
                    x: snapOn && Math.abs(x) < 2 ? 0 : x,
                    y: snapOn && Math.abs(y) < 2 ? 0 : y
                  }
                }
              }
            : item
        )
      );
    },
    onPointerUp: (event: React.PointerEvent<HTMLElement>) => {
      event.stopPropagation();
      elementDrag.current = null;
    },
    onPointerCancel: () => {
      elementDrag.current = null;
    }
  });
  const resizePointer = (id: string) => ({
    onPointerDown: (event: React.PointerEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      setSelectedElement(id);
      const rect = cardRef.current?.getBoundingClientRect();
      if (!rect) return;
      resizeDrag.current = {
        id,
        pointerId: event.pointerId,
        startX: event.clientX,
        size: card.elementLayout?.[id]?.size || 100,
        width: rect.width
      };
      event.currentTarget.setPointerCapture(event.pointerId);
    },
    onPointerMove: (event: React.PointerEvent<HTMLButtonElement>) => {
      const drag = resizeDrag.current;
      if (!drag || drag.id !== id || drag.pointerId !== event.pointerId) return;
      const size = Math.max(
        50,
        Math.min(
          180,
          Math.round(
            drag.size + ((event.clientX - drag.startX) / drag.width) * 120
          )
        )
      );
      setCards((old) =>
        old.map((item) =>
          item.id === activeId
            ? {
                ...item,
                elementLayout: {
                  ...(item.elementLayout || {}),
                  [id]: {
                    ...(item.elementLayout?.[id] || { x: 0, y: 0, size: 100 }),
                    size
                  }
                }
              }
            : item
        )
      );
    },
    onPointerUp: (event: React.PointerEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      resizeDrag.current = null;
    },
    onPointerCancel: () => {
      resizeDrag.current = null;
    }
  });
  const download = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const vcf = () =>
    download(
      new Blob([contact], { type: 'text/vcard;charset=utf-8' }),
      `${card.name || 'contact'}.vcf`
    );
  const importVcf = async (file?: File) => {
    if (!file) return;
    const text = await file.text();
    const unfold = text.replace(/\r?\n[ \t]/g, '');
    const read = (keyName: string) => {
      const line = unfold
        .split(/\r?\n/)
        .find((line) => line.toUpperCase().startsWith(keyName.toUpperCase()));
      return (
        line
          ?.slice(line.indexOf(':') + 1)
          .replace(/\\n/gi, '\n')
          .replace(/\\,/g, ',')
          .replace(/\\;/g, ';')
          .replace(/\\\\/g, '\\') || ''
      );
    };
    if (!/^BEGIN:VCARD/im.test(text)) {
      setStatus('That file does not contain a vCard contact.');
      return;
    }
    setCards((old) =>
      old.map((item) =>
        item.id === activeId
          ? {
              ...item,
              name: read('FN'),
              company: read('ORG'),
              role: read('TITLE'),
              email: read('EMAIL'),
              phone: read('TEL'),
              website: read('URL'),
              location: read('ADR').replace(/;/g, ' ').trim()
            }
          : item
      )
    );
    setStatus('Contact imported. Review the fields before sharing.');
  };
  const backup = () =>
    download(
      new Blob([JSON.stringify({ cards, active: activeId }, null, 2)], {
        type: 'application/json'
      }),
      'ihavesomework-business-cards.json'
    );
  const importBackup = (file?: File) => {
    if (!file) return;
    file.text().then((text) => {
      try {
        const data = JSON.parse(text);
        if (
          !Array.isArray(data.cards) ||
          !data.cards.length ||
          data.cards.length > 100
        )
          throw new Error();
        const loaded = data.cards.map((item: Partial<Card>) => ({
          ...blank(),
          ...item,
          id: crypto.randomUUID()
        }));
        setCards(loaded);
        setActiveId(loaded[0].id);
        setStatus(
          `Imported ${loaded.length} card${loaded.length === 1 ? '' : 's'}.`
        );
      } catch {
        setStatus(
          'Could not import this backup. Choose a business card JSON backup.'
        );
      }
    });
  };
  const exportImage = async (type: 'image/png' | 'image/jpeg') => {
    const node = cardRef.current;
    if (!node) return;
    const clone = node.cloneNode(true) as HTMLElement;
    const copyStyles = (source: Element, target: Element) => {
      const computed = getComputedStyle(source);
      const inline = (target as HTMLElement).style;
      for (let i = 0; i < computed.length; i++) {
        const prop = computed[i];
        inline.setProperty(
          prop,
          computed.getPropertyValue(prop),
          computed.getPropertyPriority(prop)
        );
      }
      Array.from(source.children).forEach((child, index) => {
        const targetChild = target.children[index];
        if (targetChild) copyStyles(child, targetChild);
      });
    };
    copyStyles(node, clone);
    clone.style.cssText += `;position:relative;left:0;top:0;margin:0;width:${node.clientWidth}px;height:${node.clientHeight}px;max-width:none;min-height:0;`;
    clone
      .querySelectorAll('.business-card-guides,.business-card-resize-handle')
      .forEach((element) => element.remove());
    clone
      .querySelectorAll<HTMLElement>('[data-card-element]')
      .forEach((element) => {
        element.style.outline = 'none';
      });
    try {
      await Promise.all(
        Array.from(clone.querySelectorAll('img')).map((img) =>
          img.decode().catch(() => undefined)
        )
      );
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${
        node.clientWidth * 3
      }" height="${node.clientHeight * 3}" viewBox="0 0 ${node.clientWidth} ${
        node.clientHeight
      }"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml">${new XMLSerializer().serializeToString(
        clone
      )}</div></foreignObject></svg>`;
      const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const image = new Image();
      image.src = url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = node.clientWidth * 3;
      canvas.height = node.clientHeight * 3;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      if (type === 'image/jpeg') {
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      ctx.drawImage(image, 0, 0);
      canvas.toBlob(
        (file) =>
          file &&
          download(
            file,
            `${card.name || 'business-card'}-${side}.${
              type === 'image/png' ? 'png' : 'jpg'
            }`
          ),
        type,
        0.94
      );
      URL.revokeObjectURL(url);
    } catch {
      setStatus(
        'Image export could not complete in this browser. Try Print / Save PDF.'
      );
    } finally {
      clone.remove();
    }
  };
  const png = async () => exportImage('image/png');
  const jpg = async () => exportImage('image/jpeg');
  const share = async () => {
    const {
      photo: _photo,
      backPhoto: _backPhoto,
      images: _images,
      ...shareCard
    } = card;
    const url = `${location.origin}${
      location.pathname
    }#card=${encodeURIComponent(JSON.stringify(shareCard))}`;
    try {
      await navigator.clipboard.writeText(url);
      setStatus(
        'Share link copied. Anyone with the link can view these card details.'
      );
    } catch {
      window.prompt('Copy your share link', url);
    }
  };
  const exportPdf = () => {
    setPrintAll(false);
    window.print();
  };
  const printSheet = () => {
    setPrintAll(true);
    setTimeout(() => window.print(), 100);
  };
  const fields: [keyof Card, string, string][] = [
    ['name', 'Full name', 'Alex Morgan'],
    ['role', 'Job title', 'Product Designer'],
    ['company', 'Company', 'Studio North'],
    ['email', 'Email', 'alex@example.com'],
    ['phone', 'Phone', '+1 555 010 1234'],
    ['website', 'Website', 'https://example.com'],
    ['location', 'Location', 'New York, NY'],
    ['linkedin', 'LinkedIn URL', 'https://linkedin.com/in/…'],
    ['instagram', 'Instagram URL', 'https://instagram.com/…']
  ];
  if (viewerMode)
    return (
      <main className="business-card-tool business-card-public-view">
        <section className="business-card-preview-wrap">
          <article
            className={`business-card-preview business-card-${card.style} business-card-theme-${card.theme} business-card-front business-card-pattern-${card.pattern}`}
            style={
              {
                '--card-accent': card.color,
                '--card-aspect': card.size === 'square' ? '1 / 1' : '1.75 / 1'
              } as React.CSSProperties
            }
          >
            {card.photo && (
              <img
                className="business-card-photo"
                data-card-element="photo"
                src={card.photo}
                alt=""
              />
            )}
            <div
              className="business-card-copy"
              style={{
                fontFamily: card.font,
                textAlign: card.align as CanvasTextAlign
              }}
            >
              <div className="business-card-brand" data-card-element="company">
                {card.company}
              </div>
              <div className="business-card-person" data-card-element="name">
                {card.name}
              </div>
              <div className="business-card-role" data-card-element="role">
                {card.role}
              </div>
              <div
                className="business-card-contact"
                data-card-element="contact"
              >
                {card.location && <span>{card.location}</span>}
              </div>
            </div>
            {qr && (
              <img
                className="business-card-qr"
                data-card-element="qr"
                src={qr}
                alt="Contact QR code"
              />
            )}
          </article>
          <nav className="business-card-public-actions">
            {card.phone && <a href={`tel:${card.phone}`}>Call</a>}
            {card.email && <a href={`mailto:${card.email}`}>Email</a>}
            {card.website && (
              <a
                href={
                  card.website.startsWith('http')
                    ? card.website
                    : `https://${card.website}`
                }
              >
                Website
              </a>
            )}
            {card.linkedin && (
              <a
                href={
                  card.linkedin.startsWith('http')
                    ? card.linkedin
                    : `https://${card.linkedin}`
                }
              >
                LinkedIn
              </a>
            )}
            {card.instagram && (
              <a
                href={
                  card.instagram.startsWith('http')
                    ? card.instagram
                    : `https://${card.instagram}`
                }
              >
                Instagram
              </a>
            )}
            <a
              href={`data:text/vcard;charset=utf-8,${encodeURIComponent(
                contact
              )}`}
              download={`${card.name || 'contact'}.vcf`}
            >
              Save contact
            </a>
          </nav>
        </section>
      </main>
    );
  return (
    <main className="business-card-tool">
      <header className="business-card-heading">
        <span>CAREER · PERSONAL BRAND</span>
        <Typography variant="h3">Digital business card</Typography>
        <Typography color="text.secondary">
          Design, download and share your contact card.
        </Typography>
      </header>
      <div className="business-card-saved-row">
        <TextField
          select
          size="small"
          label="My cards"
          value={activeId}
          onChange={(e) => {
            setActiveId(e.target.value);
            setSide('front');
          }}
        >
          <MenuItem value="" disabled>
            Select a card
          </MenuItem>
          {cards.map((item, i) => (
            <MenuItem key={item.id} value={item.id}>
              {item.name || `Untitled card ${i + 1}`}
            </MenuItem>
          ))}
        </TextField>
        <Button
          variant="outlined"
          onClick={() => {
            const next = blank();
            setCards((old) => [...old, next]);
            setActiveId(next.id);
            setSide('front');
          }}
        >
          + New card
        </Button>
        <Button
          onClick={() => {
            const next = {
              ...structuredClone(card),
              id: crypto.randomUUID(),
              name: card.name ? card.name + ' (copy)' : ''
            };
            setCards((old) => [...old, next]);
            setActiveId(next.id);
            setStatus('Card duplicated.');
          }}
        >
          Duplicate
        </Button>
        <Button onClick={backup}>Export backup</Button>
        <Button component="label" variant="outlined">
          Import backup
          <input
            hidden
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              importBackup(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </Button>
        <Button onClick={printSheet} disabled={cards.length < 2}>
          Print all cards
        </Button>
        <Button
          color="error"
          disabled={cards.length < 2}
          onClick={() => {
            const remaining = cards.filter((item) => item.id !== activeId);
            setCards(remaining);
            setActiveId(remaining[0].id);
          }}
        >
          Delete card
        </Button>
      </div>
      <div className="business-card-layout">
        <section className="business-card-form" aria-label="Card details">
          <nav
            className="business-card-tabs"
            aria-label="Editor sections"
            role="tablist"
          >
            {[
              ['details', 'Details'],
              ['design', 'Design'],
              ['images', 'Images'],
              ['back', 'Back'],
              ['qr', 'QR code']
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={panel === id}
                aria-controls={'card-panel-' + id}
                onClick={() => {
                  setPanel(id);
                  if (id === 'back') {
                    setSide('back');
                    setSelectedElement('backText');
                  } else if (id === 'images') {
                    setSide('front');
                    setSelectedElement(
                      card.images.length
                        ? 'image:' + card.images[0].id
                        : card.photo
                          ? 'photo'
                          : 'name'
                    );
                  }
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="business-card-form-head">
            <strong>
              {
                {
                  details: 'Contact details',
                  design: 'Templates & style',
                  images: 'Photos & images',
                  back: 'Back of card',
                  qr: 'QR code'
                }[panel]
              }
            </strong>
            <span>
              {
                {
                  details:
                    'Introduce yourself and choose how people reach you.',
                  design: 'Choose a starting style, then make it yours.',
                  images:
                    'Add up to five images. Select a layer to crop or resize.',
                  back: 'Add a message, image or contact details to the reverse.',
                  qr: 'Choose what your QR code opens and customize its colors.'
                }[panel]
              }
            </span>
          </div>
          {panel === 'details' && (
            <div
              className="business-card-fields"
              id="card-panel-details"
              role="tabpanel"
              aria-label="details settings"
            >
              {fields.map(([field, label, placeholder]) => (
                <TextField
                  key={field}
                  label={label}
                  placeholder={placeholder}
                  value={card[field]}
                  onChange={(e) => update(field, e.target.value)}
                  size="small"
                  fullWidth
                />
              ))}
            </div>
          )}
          {panel === 'design' && (
            <div
              className="business-card-fields"
              id="card-panel-design"
              role="tabpanel"
              aria-label="design settings"
            >
              <div className="business-card-template-gallery">
                {cardTemplates.map((template) => (
                  <button
                    type="button"
                    key={template.theme}
                    className={
                      'business-card-template' +
                      (card.theme === template.theme ? ' is-active' : '')
                    }
                    aria-pressed={card.theme === template.theme}
                    onClick={() => {
                      setCards((old) =>
                        old.map((item) =>
                          item.id === activeId
                            ? {
                                ...item,
                                theme: template.theme,
                                color: template.color,
                                font: template.font,
                                pattern: template.pattern,
                                style: 'modern'
                              }
                            : item
                        )
                      );
                      setStatus(
                        template.name +
                          ' applied. Your content and positioning are preserved.'
                      );
                    }}
                  >
                    <span
                      className="business-card-template-art"
                      style={{
                        background: template.background,
                        color: [
                          'paper',
                          'lavender',
                          'terracotta',
                          'mint',
                          'peach'
                        ].includes(template.theme)
                          ? '#29263d'
                          : 'white'
                      }}
                    >
                      <b style={{ fontFamily: template.font }}>Aa</b>
                      <i style={{ background: template.color }} />
                      <small>YOUR NAME</small>
                      <em>▦</em>
                    </span>
                    <span>{template.name}</span>
                  </button>
                ))}
              </div>{' '}
              <TextField
                select
                label="Card style"
                value={card.style}
                onChange={(e) => update('style', e.target.value)}
                size="small"
              >
                <MenuItem value="modern">Modern</MenuItem>
                <MenuItem value="minimal">Minimal</MenuItem>
                <MenuItem value="bold">Bold</MenuItem>
              </TextField>
              <TextField
                select
                label="Print size"
                value={card.size}
                onChange={(e) => update('size', e.target.value)}
                size="small"
              >
                <MenuItem value="standard">Standard · 3.5 × 2 in</MenuItem>
                <MenuItem value="square">Square · 3.5 × 3.5 in</MenuItem>
              </TextField>
              <TextField
                select
                label="Card theme"
                value={card.theme}
                onChange={(e) => update('theme', e.target.value)}
                size="small"
              >
                <MenuItem value="midnight">Midnight · modern</MenuItem>
                <MenuItem value="ocean">Ocean · calm</MenuItem>
                <MenuItem value="forest">Forest · natural</MenuItem>
                <MenuItem value="sunset">Sunset · creative</MenuItem>
                <MenuItem value="royal">Royal · premium</MenuItem>
                <MenuItem value="paper">Paper · minimal</MenuItem>
                <MenuItem value="mono">Monochrome · classic</MenuItem>
                <MenuItem value="citrus">Citrus · vibrant</MenuItem>
                <MenuItem value="rose">Rose · elegant</MenuItem>
                <MenuItem value="tech">Tech · digital</MenuItem>
                <MenuItem value="sand">Sand · warm</MenuItem>
                <MenuItem value="ice">Ice · clean</MenuItem>
                <MenuItem value="cobalt">Cobalt · bold</MenuItem>
                <MenuItem value="copper">Copper · artisan</MenuItem>
                {cardTemplates
                  .filter((item) =>
                    [
                      'lavender',
                      'terracotta',
                      'mint',
                      'noir',
                      'peach',
                      'slate'
                    ].includes(item.theme)
                  )
                  .map((item) => (
                    <MenuItem key={item.theme} value={item.theme}>
                      {item.name}
                    </MenuItem>
                  ))}
              </TextField>
              <TextField
                select
                label="Font"
                value={card.font}
                onChange={(e) => update('font', e.target.value)}
                size="small"
              >
                <MenuItem value="Arial">Arial</MenuItem>
                <MenuItem value="Georgia">Georgia</MenuItem>
                <MenuItem value="Verdana">Verdana</MenuItem>
                <MenuItem value="Trebuchet MS">Trebuchet</MenuItem>
              </TextField>
              <TextField
                select
                label="Text alignment"
                value={card.align}
                onChange={(e) => update('align', e.target.value)}
                size="small"
              >
                <MenuItem value="left">Left</MenuItem>
                <MenuItem value="center">Center</MenuItem>
                <MenuItem value="right">Right</MenuItem>
              </TextField>
              <TextField
                select
                label="Background pattern"
                value={card.pattern}
                onChange={(e) => update('pattern', e.target.value)}
                size="small"
              >
                <MenuItem value="glow">Soft glow</MenuItem>
                <MenuItem value="dots">Dots</MenuItem>
                <MenuItem value="stripes">Stripes</MenuItem>
                <MenuItem value="plain">Plain</MenuItem>
              </TextField>
              <label className="business-card-color">
                <span>Accent color</span>
                <input
                  type="color"
                  value={card.color}
                  onChange={(e) => update('color', e.target.value)}
                />
              </label>
            </div>
          )}
          {panel === 'images' && (
            <div
              className="business-card-fields"
              id="card-panel-images"
              role="tabpanel"
              aria-label="images settings"
            >
              {' '}
              <label className="business-card-upload">
                Logo / profile photo
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file && file.size < 2_000_000) {
                      const reader = new FileReader();
                      reader.onload = () =>
                        update('photo', String(reader.result));
                      reader.readAsDataURL(file);
                    } else if (file) setStatus('Choose an image under 2 MB.');
                    e.target.value = '';
                  }}
                />
              </label>
              <label className="business-card-upload">
                Add images · {(card.images || []).length}/5
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  multiple
                  disabled={(card.images || []).length >= 5}
                  onChange={(e) => {
                    addImages(e.target.files);
                    e.target.value = '';
                  }}
                />
              </label>
              {(card.images || []).length > 0 && (
                <div className="business-card-image-list">
                  <strong>Image layers</strong>
                  {card.images.map((image, index) => (
                    <div className="business-card-image-row" key={image.id}>
                      <img src={image.src} alt="" />
                      <span>Image {index + 1}</span>
                      <Button
                        size="small"
                        variant={
                          selectedElement === 'image:' + image.id
                            ? 'contained'
                            : 'outlined'
                        }
                        onClick={() => setSelectedElement('image:' + image.id)}
                      >
                        Edit / crop
                      </Button>
                      <Button
                        size="small"
                        color="error"
                        onClick={() => {
                          setCards((old) =>
                            old.map((item) =>
                              item.id === activeId
                                ? {
                                    ...item,
                                    images: item.images.filter(
                                      (layer) => layer.id !== image.id
                                    )
                                  }
                                : item
                            )
                          );
                          if (selectedElement === 'image:' + image.id)
                            setSelectedElement('name');
                        }}
                      >
                        Remove
                      </Button>
                    </div>
                  ))}
                </div>
              )}
              {card.photo && (
                <Button size="small" onClick={() => update('photo', '')}>
                  Remove image
                </Button>
              )}
            </div>
          )}
          {panel === 'back' && (
            <div
              className="business-card-fields"
              id="card-panel-back"
              role="tabpanel"
              aria-label="back settings"
            >
              {' '}
              <TextField
                label="Back of card"
                multiline
                minRows={3}
                placeholder="Optional message or call to action"
                value={card.back}
                onChange={(e) => update('back', e.target.value)}
                size="small"
                fullWidth
              />
              <label className="business-card-upload">
                Back-side image
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file && file.size < 750_000) {
                      const reader = new FileReader();
                      reader.onload = () =>
                        update('backPhoto', String(reader.result));
                      reader.readAsDataURL(file);
                    } else if (file)
                      setStatus('Choose a back image under 750 KB.');
                    e.target.value = '';
                  }}
                />
              </label>
              <label className="business-card-check">
                <input
                  type="checkbox"
                  checked={card.backShowContact}
                  onChange={(e) => update('backShowContact', e.target.checked)}
                />{' '}
                Show contact details on back
              </label>
              <label className="business-card-check">
                <input
                  type="checkbox"
                  checked={card.backShowQR}
                  onChange={(e) => update('backShowQR', e.target.checked)}
                />{' '}
                Show QR code on back
              </label>
            </div>
          )}
          {panel === 'qr' && (
            <div
              className="business-card-fields"
              id="card-panel-qr"
              role="tabpanel"
              aria-label="qr settings"
            >
              {' '}
              <TextField
                select
                label="QR opens"
                value={card.qrMode}
                onChange={(e) => update('qrMode', e.target.value)}
                size="small"
              >
                <MenuItem value="contact">Save contact (vCard)</MenuItem>
                <MenuItem value="website">Website</MenuItem>
                <MenuItem value="linkedin">LinkedIn</MenuItem>
                <MenuItem value="instagram">Instagram</MenuItem>
                <MenuItem value="custom">Custom link</MenuItem>
              </TextField>
              {card.qrMode === 'custom' && (
                <TextField
                  label="Custom QR URL"
                  value={card.customUrl}
                  onChange={(e) => update('customUrl', e.target.value)}
                  size="small"
                  fullWidth
                />
              )}
              <label className="business-card-color">
                <span>QR logo</span>
                <input
                  type="checkbox"
                  checked={card.qrLogo}
                  disabled={!card.photo}
                  onChange={(e) => update('qrLogo', e.target.checked)}
                />
              </label>
              <label className="business-card-color">
                <span>QR foreground</span>
                <input
                  type="color"
                  value={card.qrDark}
                  onChange={(e) => update('qrDark', e.target.value)}
                />
              </label>
              <label className="business-card-color">
                <span>QR background</span>
                <input
                  type="color"
                  value={card.qrLight}
                  onChange={(e) => update('qrLight', e.target.value)}
                />
              </label>
            </div>
          )}
          <div className="business-card-actions">
            <Button variant="contained" onClick={exportPdf}>
              Print / Save PDF
            </Button>
            <Button variant="outlined" onClick={() => void png()}>
              Download {side} PNG
            </Button>
            <Button variant="outlined" onClick={() => void jpg()}>
              Download JPG
            </Button>
            <Button variant="outlined" onClick={vcf}>
              Download .vcf
            </Button>
            <Button component="label" variant="outlined">
              Import .vcf
              <input
                hidden
                type="file"
                accept=".vcf,text/vcard"
                onChange={(e) => {
                  void importVcf(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </Button>
            <Button variant="outlined" onClick={() => void share()}>
              Copy share link
            </Button>
            {qr && (
              <Button component="a" href={qr} download="contact-card-qr.png">
                Download QR
              </Button>
            )}
          </div>
          <small className="business-card-status" role="status">
            {status} Share links include card text fields in the URL, not the
            uploaded image.
          </small>
        </section>
        <section
          className="business-card-preview-wrap"
          aria-label="Live business card preview"
        >
          <div className="business-card-preview-label">
            <strong>LIVE PREVIEW</strong>
            <span>
              {card.qrMode === 'contact'
                ? 'Scan QR to save contact'
                : 'QR opens ' + card.qrMode}
            </span>
          </div>
          <div className="business-card-side-switch">
            <Button
              size="small"
              variant={cleanPreview ? 'contained' : 'outlined'}
              onClick={() => setCleanPreview(!cleanPreview)}
            >
              {cleanPreview ? 'Edit card' : 'Clean preview'}
            </Button>
            <Button
              size="small"
              variant={side === 'front' ? 'contained' : 'outlined'}
              onClick={() => {
                setSide('front');
                setSelectedElement('name');
              }}
            >
              Front
            </Button>
            <Button
              size="small"
              variant={side === 'back' ? 'contained' : 'outlined'}
              onClick={() => {
                setSide('back');
                setSelectedElement('backText');
              }}
            >
              Back
            </Button>
          </div>
          <article
            ref={cardRef}
            className={`business-card-preview business-card-${card.style} business-card-theme-${card.theme} business-card-${side} business-card-pattern-${card.pattern}`}
            style={
              {
                '--card-accent': card.color,
                '--card-aspect': card.size === 'square' ? '1 / 1' : '1.75 / 1'
              } as React.CSSProperties
            }
          >
            {guidesOn && !cleanPreview && (
              <div className="business-card-guides" aria-hidden="true">
                <i />
                <i />
                <b />
              </div>
            )}
            {side === 'front' &&
              (card.images || []).map((image, index) => (
                <img
                  key={image.id}
                  className="business-card-image-layer"
                  data-card-element={'image:' + image.id}
                  alt={'Card image ' + (index + 1)}
                  src={image.src}
                  onClick={() => setSelectedElement('image:' + image.id)}
                  style={elementStyle('image:' + image.id)}
                  {...elementPointer('image:' + image.id)}
                />
              ))}
            {side === 'front' && card.photo && (
              <img
                className="business-card-photo"
                data-card-element="photo"
                onClick={() => setSelectedElement('photo')}
                style={elementStyle('photo')}
                {...elementPointer('photo')}
                src={card.photo}
                alt="Card logo or profile"
              />
            )}
            <div
              className="business-card-copy"
              style={{
                transform:
                  card.x || card.y
                    ? `translate(${card.x}%, ${card.y}%)`
                    : undefined,
                textAlign: card.align as CanvasTextAlign,
                fontFamily: card.font
              }}
            >
              {side === 'front' ? (
                <>
                  <div
                    className="business-card-brand"
                    data-card-element="company"
                    onClick={() => setSelectedElement('company')}
                    style={elementStyle('company')}
                    {...elementPointer('company')}
                  >
                    {card.company || 'YOUR BRAND'}
                  </div>
                  <div
                    className="business-card-person"
                    data-card-element="name"
                    onClick={() => setSelectedElement('name')}
                    style={elementStyle('name')}
                    {...elementPointer('name')}
                  >
                    {card.name || 'Your name'}
                  </div>
                  <div
                    className="business-card-role"
                    data-card-element="role"
                    onClick={() => setSelectedElement('role')}
                    style={elementStyle('role')}
                    {...elementPointer('role')}
                  >
                    {card.role || 'Your role'}
                  </div>
                  <div
                    className="business-card-contact"
                    data-card-element="contact"
                    onClick={() => setSelectedElement('contact')}
                    style={elementStyle('contact')}
                    {...elementPointer('contact')}
                  >
                    {card.email && <span>{card.email}</span>}
                    {card.phone && <span>{card.phone}</span>}
                    {card.website && (
                      <span>{card.website.replace(/^https?:\/\//, '')}</span>
                    )}
                    {card.location && <span>{card.location}</span>}
                    {card.linkedin && (
                      <span>
                        in · {card.linkedin.replace(/^https?:\/\//, '')}
                      </span>
                    )}
                    {card.instagram && (
                      <span>
                        ◎ · {card.instagram.replace(/^https?:\/\//, '')}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div
                    className="business-card-back-message"
                    data-card-element="backText"
                    style={elementStyle('backText')}
                    {...elementPointer('backText')}
                  >
                    {card.back || 'Thank you for connecting.'}
                  </div>
                  {side === 'back' && card.backPhoto && (
                    <img
                      className="business-card-back-image"
                      data-card-element="backImage"
                      src={card.backPhoto}
                      alt="Back of card image"
                      style={elementStyle('backImage')}
                      {...elementPointer('backImage')}
                    />
                  )}
                  {side === 'back' && card.backShowContact && (
                    <div
                      className="business-card-back-contact"
                      data-card-element="backContact"
                      style={elementStyle('backContact')}
                      {...elementPointer('backContact')}
                    >
                      {[
                        card.email,
                        card.phone,
                        card.website,
                        card.linkedin,
                        card.instagram
                      ]
                        .filter(Boolean)
                        .map((value, index) => (
                          <span key={index}>{value}</span>
                        ))}
                    </div>
                  )}
                </>
              )}
            </div>
            {(side === 'front' || (side === 'back' && card.backShowQR)) &&
              qr && (
                <div
                  className="business-card-qr-wrap"
                  data-card-element={side === 'front' ? 'qr' : 'backQr'}
                  onClick={() =>
                    setSelectedElement(side === 'front' ? 'qr' : 'backQr')
                  }
                  style={elementStyle(side === 'front' ? 'qr' : 'backQr')}
                  {...elementPointer(side === 'front' ? 'qr' : 'backQr')}
                >
                  <img className="business-card-qr" src={qr} alt="QR code" />
                  {card.qrLogo && card.photo && side === 'front' && (
                    <img
                      className="business-card-qr-logo"
                      src={card.photo}
                      alt=""
                    />
                  )}
                </div>
              )}
            {!cleanPreview && handlePosition.left >= 0 && (
              <button
                type="button"
                className="business-card-resize-handle"
                style={{ left: handlePosition.left, top: handlePosition.top }}
                aria-label={`Resize ${selectedElement}`}
                title="Drag to resize selected element"
                {...resizePointer(selectedElement)}
              >
                ↘
              </button>
            )}
          </article>
          <details className="business-card-inspector" open>
            <summary>
              Position & size{' '}
              <span>Drag an element on the card to select it</span>
            </summary>
            <div className="business-card-element-controls">
              <TextField
                select
                label="Selected element"
                value={selectedElement}
                onChange={(e) => setSelectedElement(e.target.value)}
                size="small"
              >
                {(side === 'front'
                  ? [
                      ['name', 'Name'],
                      ['company', 'Company'],
                      ['role', 'Job title'],
                      ['contact', 'Contact details'],
                      ...(card.photo ? [['photo', 'Logo / photo']] : []),
                      ['qr', 'QR code'],
                      ...card.images.map((image, index) => [
                        'image:' + image.id,
                        'Image ' + (index + 1)
                      ])
                    ]
                  : [
                      ['backText', 'Back message'],
                      ...(card.backPhoto ? [['backImage', 'Back image']] : []),
                      ...(card.backShowContact
                        ? [['backContact', 'Contact details']]
                        : []),
                      ...(card.backShowQR ? [['backQr', 'QR code']] : [])
                    ]
                ).map(([id, label]) => (
                  <MenuItem key={id} value={id}>
                    {label}
                  </MenuItem>
                ))}
              </TextField>
              <label>
                Horizontal · {element.x}
                <Slider
                  min={-45}
                  max={45}
                  value={element.x}
                  onChange={(_, v) => updateElement({ x: v as number })}
                  aria-label="Selected element horizontal position"
                />
              </label>
              <label>
                Vertical · {element.y}
                <Slider
                  min={-45}
                  max={45}
                  value={element.y}
                  onChange={(_, v) => updateElement({ y: v as number })}
                  aria-label="Selected element vertical position"
                />
              </label>
              <label>
                Size · {element.size}%
                <Slider
                  min={50}
                  max={180}
                  value={element.size}
                  onChange={(_, v) => updateElement({ size: v as number })}
                  aria-label="Selected element size"
                />
              </label>
              <div className="business-card-layer-actions">
                <Button
                  size="small"
                  onClick={() => updateElement({ x: 0, y: 0, size: 100, z: 2 })}
                >
                  Reset element
                </Button>
                <Button
                  size="small"
                  onClick={() =>
                    setCards((old) =>
                      old.map((item) =>
                        item.id === activeId
                          ? { ...item, elementLayout: {}, x: 0, y: 0 }
                          : item
                      )
                    )
                  }
                >
                  Reset layout
                </Button>
                <Button size="small" onClick={() => moveLayer(1)}>
                  Bring forward
                </Button>
                <Button size="small" onClick={() => moveLayer(-1)}>
                  Send backward
                </Button>
                <Button
                  size="small"
                  onClick={() => restoreHistory('undo')}
                  disabled={!past.current.length}
                >
                  Undo
                </Button>
                <Button
                  size="small"
                  onClick={() => restoreHistory('redo')}
                  disabled={!future.current.length}
                >
                  Redo
                </Button>
                <Button
                  size="small"
                  variant={snapOn ? 'contained' : 'outlined'}
                  onClick={() => setSnapOn(!snapOn)}
                >
                  Snap {snapOn ? 'on' : 'off'}
                </Button>
                <Button
                  size="small"
                  variant={guidesOn ? 'contained' : 'outlined'}
                  onClick={() => setGuidesOn(!guidesOn)}
                >
                  Guides {guidesOn ? 'on' : 'off'}
                </Button>
              </div>
            </div>
            {selectedImage && (
              <div className="business-card-crop-controls">
                <strong>Image crop</strong>
                <TextField
                  select
                  size="small"
                  label="Fit mode"
                  value={selectedImage.fit}
                  onChange={(e) =>
                    updateImage(selectedImage.id, {
                      fit: e.target.value as CardImage['fit']
                    })
                  }
                >
                  <MenuItem value="fit">Fit image</MenuItem>
                  <MenuItem value="fill">Fill frame</MenuItem>
                  <MenuItem value="custom">Custom crop</MenuItem>
                </TextField>
                {selectedImage.fit === 'custom' && (
                  <>
                    <label>
                      Horizontal crop · {selectedImage.cropX}%
                      <Slider
                        min={0}
                        max={100}
                        value={selectedImage.cropX}
                        onChange={(_, v) =>
                          updateImage(selectedImage.id, { cropX: v as number })
                        }
                      />
                    </label>
                    <label>
                      Vertical crop · {selectedImage.cropY}%
                      <Slider
                        min={0}
                        max={100}
                        value={selectedImage.cropY}
                        onChange={(_, v) =>
                          updateImage(selectedImage.id, { cropY: v as number })
                        }
                      />
                    </label>
                  </>
                )}
                <Button
                  color="error"
                  size="small"
                  onClick={() => {
                    setCards((old) =>
                      old.map((item) =>
                        item.id === activeId
                          ? {
                              ...item,
                              images: item.images.filter(
                                (image) => image.id !== selectedImage.id
                              )
                            }
                          : item
                      )
                    );
                    setSelectedElement('name');
                  }}
                >
                  Remove image
                </Button>
              </div>
            )}
          </details>
          <div className="business-card-qr-check">
            {qrContrast < 4.5
              ? 'QR contrast is low; choose colors with stronger contrast for reliable scanning.'
              : `QR contrast ${qrContrast.toFixed(
                  1
                )}:1 looks good. Print at 2.5 cm or larger for easier scanning.`}{' '}
            {!card.name
              ? 'Add a name to make the card easier to identify.'
              : ''}{' '}
            {!card.email &&
            !card.phone &&
            !card.website &&
            !card.linkedin &&
            !card.instagram
              ? 'Add at least one contact method.'
              : ''}{' '}
            {(card.qrMode === 'custom' &&
              !/^https?:\/\//i.test(card.customUrl)) ||
            (card.qrMode === 'website' &&
              !/^https?:\/\//i.test(card.website)) ||
            (card.qrMode === 'linkedin' &&
              !/^https?:\/\//i.test(card.linkedin)) ||
            (card.qrMode === 'instagram' &&
              !/^https?:\/\//i.test(card.instagram))
              ? 'Add a complete https:// URL for this QR choice.'
              : 'QR preview generated · keep it at least 2.5 cm wide when printing for easier scanning.'}
          </div>
          <p>
            Select text, an image or the QR code on the card. Drag to move it,
            or use its corner handle to resize. Clean preview hides editing
            guides.
          </p>
        </section>
      </div>
      {printAll && (
        <>
          <div className="business-card-print-sheet">
            {cards.map((item) => (
              <PrintCard key={item.id} card={item} side="front" />
            ))}
          </div>
          <div className="business-card-print-sheet business-card-print-backs">
            {cards.map((item) => (
              <PrintCard key={item.id} card={item} side="back" />
            ))}
          </div>
        </>
      )}
    </main>
  );
}
