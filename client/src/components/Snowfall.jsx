import { useEffect, useRef } from 'react';

export default function Snowfall() {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const context = canvas.getContext('2d');
    if (!context) return undefined;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let width = 0;
    let height = 0;
    let dpr = 1;
    let flakes = [];
    let frame = 0;
    let running = true;

    function makeFlake(randomY = true) {
      const depth = Math.random();
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : -20,
        radius: 0.8 + depth * 2.6,
        speed: 0.25 + depth * 0.85,
        drift: (Math.random() - 0.5) * 0.5,
        sway: Math.random() * Math.PI * 2,
        swaySpeed: 0.004 + Math.random() * 0.01,
        alpha: 0.25 + depth * 0.6,
        depth,
      };
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      const target = width < 640 ? 46 : width < 1100 ? 78 : 120;
      flakes = Array.from({ length: target }, () => makeFlake(true));
    }

    function draw() {
      context.clearRect(0, 0, width, height);
      for (const flake of flakes) {
        context.beginPath();
        context.fillStyle = `rgba(255,255,255,${flake.alpha})`;
        context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
        context.fill();
        if (flake.radius > 2.2) {
          context.beginPath();
          context.fillStyle = `rgba(180,225,255,${flake.alpha * 0.5})`;
          context.arc(flake.x, flake.y, flake.radius * 1.9, 0, Math.PI * 2);
          context.fill();
        }
      }
    }

    function tick() {
      if (!running) return;
      for (const flake of flakes) {
        flake.sway += flake.swaySpeed;
        flake.y += flake.speed;
        flake.x += flake.drift + Math.sin(flake.sway) * 0.5 * flake.depth;
        if (flake.y - flake.radius > height + 10) {
          Object.assign(flake, makeFlake(false), { x: Math.random() * width, y: -10 });
        }
        if (flake.x < -20) flake.x = width + 10;
        if (flake.x > width + 20) flake.x = -10;
      }
      draw();
      frame = window.requestAnimationFrame(tick);
    }

    resize();
    draw();
    if (!reduceMotion) frame = window.requestAnimationFrame(tick);

    const onResize = () => {
      resize();
      draw();
    };
    const onVisibility = () => {
      if (document.hidden) {
        running = false;
        window.cancelAnimationFrame(frame);
      } else if (!reduceMotion) {
        running = true;
        frame = window.requestAnimationFrame(tick);
      }
    };

    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      running = false;
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return <canvas ref={canvasRef} className="snow-canvas" aria-hidden="true" />;
}
