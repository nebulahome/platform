/**
 * What a camera shows before its first picture, as the canvas draws it: a dim room - the floor,
 * a sofa, a door - under the ground of the picture's box. Its colours are the drawing's own
 * (`art-*`), the same in both themes.
 */

/** The ground of a camera's picture box, behind the placeholder and the picture alike. */
export const CAMERA_GROUND =
  'bg-linear-to-b from-art-camera-sky via-art-camera-wall via-55% to-art-camera-floor';

/**
 * The room drawn where the camera's picture will be.
 *
 * @returns The drawing.
 */
export function CameraPlaceholder() {
  return (
    <>
      <span
        aria-hidden="true"
        className="absolute inset-x-[-10%] -bottom-[30%] h-[70%] rounded-t-[50%] bg-art-camera-ground"
      />
      <span
        aria-hidden="true"
        className="absolute bottom-[18%] left-[22%] h-[24%] w-[34%] rounded-t-field rounded-b-[4px] bg-border-strong"
      />
      <span
        aria-hidden="true"
        className="absolute right-[12%] bottom-[30%] h-[44%] w-[16%] rounded-[4px] border-2 border-b-0 border-foreground-muted/18"
      />
    </>
  );
}
