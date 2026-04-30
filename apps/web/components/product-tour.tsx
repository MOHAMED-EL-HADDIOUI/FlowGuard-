'use client';

import { useState, useEffect } from 'react';
import useSWR from 'swr';
import { HelpCircle, X, ChevronRight, ChevronLeft, Sparkles } from 'lucide-react';
import { cn } from '../lib/utils';
import fetcher, { API_URL } from '../lib/fetcher';

const TOUR_COMPLETED_KEY = 'flowguard_tour_completed';

interface TourStep {
  id: string;
  title: string;
  content: string;
  target: string;
}

export function ProductTour() {
  const [isOpen, setIsOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(0);
  const [tourCompleted, setTourCompleted] = useState(false);

  useEffect(() => {
    setTourCompleted(localStorage.getItem(TOUR_COMPLETED_KEY) === 'true');
  }, []);

  const shouldFetch = !tourCompleted;
  const { data } = useSWR(shouldFetch ? `${API_URL}/v1/onboarding/guide` : null, fetcher);

  const steps: TourStep[] = data?.steps || [];

  const handleNext = () => {
    if (currentStep < steps.length - 1) {
      setCurrentStep(prev => prev + 1);
    } else {
      setIsOpen(false);
      setTourCompleted(true);
      localStorage.setItem(TOUR_COMPLETED_KEY, 'true');
    }
  };

  const handlePrev = () => {
    if (currentStep > 0) {
      setCurrentStep(prev => prev - 1);
    }
  };

  if (tourCompleted || steps.length === 0) return null;

  return (
    <div className="fixed bottom-6 right-6 z-[100]">
      {!isOpen ? (
        <button
          onClick={() => setIsOpen(true)}
          className="w-12 h-12 bg-blue-600 hover:bg-blue-500 text-white rounded-full flex items-center justify-center shadow-lg shadow-blue-600/20 transition-all hover:scale-110 group"
          aria-label="Start Product Tour"
        >
          <HelpCircle size={24} />
          <div className="absolute -top-1 -right-1 w-4 h-4 bg-red-500 rounded-full border-2 border-background animate-bounce" />
        </button>
      ) : (
        <div className="w-80 max-w-[calc(100vw-2rem)] bg-zinc-900 border border-white/10 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in slide-in-from-bottom-4 duration-300">
          <div className="p-4 bg-blue-600 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles size={16} />
              <span className="text-xs font-bold uppercase tracking-wider">Product Tour</span>
            </div>
            <button onClick={() => setIsOpen(false)} className="hover:bg-white/10 p-1 rounded-md" aria-label="Close tour">
              <X size={16} />
            </button>
          </div>

          <div className="p-5 space-y-4">
            <div className="space-y-2">
              <h3 className="font-bold text-lg">{steps[currentStep].title}</h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                {steps[currentStep].content}
              </p>
            </div>

            <div className="flex items-center justify-between pt-2">
              <div className="flex gap-1">
                {steps.map((_, i) => (
                  <div
                    key={i}
                    className={cn(
                      "w-1.5 h-1.5 rounded-full transition-all",
                      i === currentStep ? "bg-blue-500 w-4" : "bg-white/20"
                    )}
                  />
                ))}
              </div>

              <div className="flex gap-2">
                <button
                  disabled={currentStep === 0}
                  onClick={handlePrev}
                  className="p-1.5 rounded-md hover:bg-white/5 disabled:opacity-30 transition-colors"
                  aria-label="Previous step"
                >
                  <ChevronLeft size={18} />
                </button>
                <button
                  onClick={handleNext}
                  className="bg-white text-black px-4 py-1.5 rounded-lg text-xs font-bold hover:bg-slate-200 transition-colors flex items-center gap-1"
                >
                  {currentStep === steps.length - 1 ? 'Finish' : 'Next'}
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}