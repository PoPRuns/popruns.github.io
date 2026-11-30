using Microsoft.JSInterop;

namespace PoprunsBlazorPages.Pages;

public static class JsUtils
{
    private static async Task InvokeVoidAsync(IJSRuntime js, string identifier, params object?[]? args)
    {
        try
        {
            await js.InvokeVoidAsync(identifier, args);
        }
        catch (Exception e)
        {
            Console.WriteLine($"Failed to invoke JS function \"{identifier}\"");
            Console.WriteLine(e.Message);
        }
    }

    public static async Task SetFavicon(this IJSRuntime js, string href)
    {
        await InvokeVoidAsync(js, "setFavicon", href);
    }
}