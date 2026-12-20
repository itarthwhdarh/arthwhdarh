// Current articles store an ordered gallery. Older articles use a single image URL.
export function newsImages(item) {
    const images = Array.isArray(item.images) ? item.images.filter(Boolean) : [];
    if (!images.length && item.imageUrl) images.push(item.imageUrl);
    return images;
}

const dateFormat = new Intl.DateTimeFormat('ar-SA-u-ca-gregory', {
    year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Riyadh'
});

export function newsDate(value) {
    if (!value) return '';
    const date = value.toDate ? value.toDate() : new Date(value.seconds != null ? value.seconds * 1000 : value);
    return Number.isNaN(date.getTime()) ? '' : dateFormat.format(date);
}
