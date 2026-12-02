import { AlertCircle, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

export function LoadingState({
    text = "Workspace wird geladen …",
}: {
    text?: string;
}) {
    return (
        <div className="state-panel" role="status">
            <LoaderCircle className="spinner" size={22} />
            <p>{text}</p>
        </div>
    );
}
export function ErrorState({
    message,
    retry,
}: {
    message: string;
    retry?: () => void;
}) {
    return (
        <div className="state-panel" role="alert">
            <AlertCircle size={24} />
            <h2>Das hat nicht geklappt.</h2>
            <p>{message}</p>
            {retry && (
                <Button variant="outline" onClick={retry}>
                    Erneut versuchen
                </Button>
            )}
        </div>
    );
}
