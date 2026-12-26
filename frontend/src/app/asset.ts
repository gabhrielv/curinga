/** The address of a file of public/, wherever the site is served: 'sfx/chip.mp3'. */
export const asset = (path: string): string => import.meta.env.BASE_URL + path
